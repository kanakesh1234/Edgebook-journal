/* Edgebook Quick Plan — floating window over TradingView (Safari + Brave/Chrome/Edge).
 *
 * - Builds all UI with DOM APIs (no innerHTML) so TradingView's Trusted Types / CSP can't break it.
 * - Reads settings + session straight from storage.local and reacts to storage.onChanged:
 *   opening, theming and syncing never wait on the service worker or the network.
 * - Optional "Instant open": the Plan Trade iframe is pre-loaded (hidden) after the page is idle.
 */
(() => {
  "use strict";

  const api = globalThis.browser ?? globalThis.chrome;
  if (!api?.runtime?.id) return;
  if (window.__edgebookQuickPlanInjected) return;
  window.__edgebookQuickPlanInjected = true;
  // After an extension update Chromium leaves the old UI in the page: clear it.
  document.querySelectorAll(".eb-qp-root").forEach((n) => n.remove());

  /* =====================================================================
   * Constants
   * ===================================================================== */

  const ORIGIN = "https://edgebook-journal.vercel.app";
  const KEYS = {
    token: "eb_session_token",
    theme: "eb_theme",
    windowState: "eb_window_state",
    settings: "eb_settings",
    syncedAt: "eb_synced_at",
    ping: "eb_ping",
  };

  const UA = navigator.userAgent || "";
  const MAC = /Mac|iPhone|iPad/.test(navigator.platform || UA);
  const IS_SAFARI = /Safari\//.test(UA) && !/Chrome\/|Chromium\/|Edg\/|OPR\//.test(UA);

  const MIN_W = 320;
  const MIN_H = 420;
  const MAX_W = 640;
  const MAX_H = 900;
  const PILL_H = 40;

  const SIZES = { compact: [340, 500], standard: [380, 560], large: [440, 680] };
  const SIZE_ORDER = ["compact", "standard", "large"];

  // [light-mode value, dark-mode value]
  const ACCENTS = {
    gold: ["#9a7226", "#d8b36a"],
    blue: ["#007aff", "#0a84ff"],
    green: ["#248a3d", "#30d158"],
    purple: ["#8944ab", "#bf5af2"],
    pink: ["#d30f45", "#ff375f"],
    orange: ["#c93400", "#ff9f0a"],
    graphite: ["#636366", "#98989d"],
  };
  const HEX = /^#[0-9a-f]{6}$/i;

  const DEFAULT_SETTINGS = {
    theme: "auto", // auto = follow the Edgebook theme | light | dark
    accent: "gold", // preset id or #rrggbb
    opacity: 100, // 60–100
    fadeIdle: false,
    radius: 22, // 12–30
    size: "standard", // compact | standard | large | custom
    controls: "mac", // mac | minimal
    snap: false,
    preload: true, // instant open
    rememberOpen: true,
    autoOpen: false, // open automatically on /chart pages
    reduceMotion: false,
  };

  const DEFAULT_WINDOW = { open: false, minimized: false, width: 380, height: 560, left: null, top: 76 };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICONS = {
    camera: { els: [["path", { d: "M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.3-1.8a1.5 1.5 0 0 1 1.2-.6h2a1.5 1.5 0 0 1 1.2.6L15.5 6h2A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z" }], ["circle", { cx: 12, cy: 12.5, r: 3.2 }]] },
    record: { els: [["circle", { cx: 12, cy: 12, r: 8 }], ["circle", { cx: 12, cy: 12, r: 3.5, fill: "currentColor", stroke: "none" }]] },
    eye: { els: [["path", { d: "M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6Z" }], ["circle", { cx: 12, cy: 12, r: 2.5 }]] },
    sliders: { els: [["path", { d: "M4 7h8M20 7h0M4 17h0M12 17h8" }], ["circle", { cx: 16, cy: 7, r: 2.6 }], ["circle", { cx: 8, cy: 17, r: 2.6 }]] },
    check: { els: [["path", { d: "M5 12.5l4.5 4.5L19 7.5" }]] },
    refresh: { els: [["path", { d: "M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" }]] },
    external: { els: [["path", { d: "M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" }]] },
    alert: { els: [["path", { d: "M12 4l9 16H3L12 4Z" }], ["path", { d: "M12 10v4M12 17.2v.1" }]] },
    expand: { els: [["path", { d: "M5 15l7-7 7 7" }]] },
    minus: { els: [["path", { d: "M5 12h14" }]] },
    close: { els: [["path", { d: "M6 6l12 12M18 6 6 18" }]] },
    gClose: { vb: "0 0 12 12", els: [["path", { d: "M3.2 3.2l5.6 5.6M8.8 3.2 3.2 8.8" }]] },
    gMin: { vb: "0 0 12 12", els: [["path", { d: "M2.8 6h6.4" }]] },
    gZoom: { vb: "0 0 12 12", els: [["path", { d: "M3.4 8.6V5.1M3.4 8.6h3.5M8.6 3.4v3.5M8.6 3.4H5.1" }]] },
  };

  /* =====================================================================
   * Helpers
   * ===================================================================== */

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, v === true ? "" : String(v));
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  function icon(name) {
    const spec = ICONS[name];
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", spec.vb || "0 0 24 24");
    svg.setAttribute("class", "eb-qp-ico");
    svg.setAttribute("aria-hidden", "true");
    for (const [tag, attrs] of spec.els) {
      const n = document.createElementNS(SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
      svg.append(n);
    }
    return svg;
  }

  function debounce(fn, ms) {
    let t = 0;
    const d = (...a) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...a), ms);
    };
    d.flush = (...a) => {
      clearTimeout(t);
      fn(...a);
    };
    return d;
  }

  const idle = (fn) => ("requestIdleCallback" in window ? window.requestIdleCallback(fn, { timeout: 2500 }) : setTimeout(fn, 1200));
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  const alive = () => {
    try { return Boolean(api.runtime?.id); } catch { return false; }
  };
  async function send(msg) {
    if (!alive()) return null;
    try { return await api.runtime.sendMessage(msg); } catch { return null; }
  }
  async function storageGet(keys) {
    try { return (await api.storage.local.get(keys)) || {}; } catch { return {}; }
  }
  async function storageSet(patch) {
    if (!alive()) return;
    try { await api.storage.local.set(patch); } catch { /* ignore */ }
  }

  function inkFor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
    return L > 0.4 ? "#1b1405" : "#ffffff";
  }

  function ago(ts) {
    if (!ts) return "Never";
    const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (s < 5) return "Just now";
    if (s < 60) return `${s}s ago`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m} min ago`;
    const hr = Math.round(m / 60);
    return hr < 24 ? `${hr} h ago` : `${Math.round(hr / 24)} d ago`;
  }

  function normalizeSettings(raw) {
    const s = { ...DEFAULT_SETTINGS, ...(raw && typeof raw === "object" ? raw : {}) };
    const bool = (v, d) => (typeof v === "boolean" ? v : d);
    const num = (v, lo, hi, d) => (Number.isFinite(+v) ? clamp(Math.round(+v), lo, hi) : d);
    return {
      theme: ["auto", "light", "dark"].includes(s.theme) ? s.theme : "auto",
      accent: own(ACCENTS, s.accent) || HEX.test(String(s.accent)) ? s.accent : "gold",
      opacity: num(s.opacity, 60, 100, 100),
      fadeIdle: bool(s.fadeIdle, false),
      radius: num(s.radius, 12, 30, 22),
      size: own(SIZES, s.size) || s.size === "custom" ? s.size : "standard",
      controls: s.controls === "minimal" ? "minimal" : "mac",
      snap: bool(s.snap, false),
      preload: bool(s.preload, true),
      rememberOpen: bool(s.rememberOpen, true),
      autoOpen: bool(s.autoOpen, false),
      reduceMotion: bool(s.reduceMotion, false),
    };
  }

  /* =====================================================================
   * State
   * ===================================================================== */

  let settings = { ...DEFAULT_SETTINGS };
  let win = { ...DEFAULT_WINDOW };
  let siteTheme = "system";
  let token = null;
  let syncedAt = 0;
  let commands = {};

  let rootEl = null;
  let titlebarEl = null;
  let iframeEl = null;
  let sheetEl = null;
  let toastEl = null;
  let badgeEl = null;
  let statusEl = null;
  let errorSubEl = null;
  let controls = {};
  let sheetBuilt = false;

  let iframeReady = false;
  let loadState = "idle"; // idle | loading | ready | error
  let loadTimer = 0;
  let toastTimer = 0;
  let manualHideTimer = 0;
  let agoTimer = 0;
  let sizeAnimTimer = 0;
  let pendingCaptures = [];
  let pendingVideos = [];
  let attachedCount = 0;
  let lastToggleAt = 0;
  let lastPingId = "";
  let lastPostedTheme = "";
  let lastPostedAccent = "";

  // Screen + voice recorder state
  let mediaRecorder = null;
  let recStream = null;
  let micStream = null;
  let recChunks = [];
  let recStartAt = 0;
  let recTimer = 0;
  let recElapsedSec = 0;
  let tabRecActive = false;
  let tabRecB64Parts = [];
  let micRelay = null;
  let needsFreshEmbedBoot = false;
  let discardAckTimer = 0;
  let discardRecording = false;

  // TradingView live trade reader state + Peak Profit (MFE) tracker
  const OVERLAY_DISMISS_KEY = "eb_overlay_dismiss_v1";
  let lastTvHash = "";
  let lastTvSnapshot = null;
  let bridgeSnapshot = null;
  let tvDismissedAt = 0;
  let overlayResetSeq = 0;
  let activeJournalSessionId = "";
  const dismissedToastSigs = new Set();
  const dismissedDomPosSigs = new Set();
  const knownToastSigs = new Set();
  let toastState = {
    instrument: null,
    direction: null,
    entryPrice: null,
    exitPrice: null,
    stopLoss: null,
    takeProfit: null,
    quantity: null,
    entryTime: null,
    exitTime: null,
    exitOrderType: null,
    exitQty: null,
    isOpen: false,
    openedAt: 0,
    closedAt: 0,
    lastToastSig: "",
    lastCloseSig: "",
  };
  function loadOverlayDismissState() {
    try {
      const raw = window.sessionStorage.getItem(OVERLAY_DISMISS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw);
      if (p && typeof p.at === "number") tvDismissedAt = p.at;
      if (Array.isArray(p?.toasts)) for (const s of p.toasts) if (typeof s === "string") dismissedToastSigs.add(s);
      if (Array.isArray(p?.doms)) for (const s of p.doms) if (typeof s === "string") dismissedDomPosSigs.add(s);
    } catch { /* ignore */ }
  }
  function saveOverlayDismissState() {
    try {
      window.sessionStorage.setItem(
        OVERLAY_DISMISS_KEY,
        JSON.stringify({
          at: tvDismissedAt,
          toasts: Array.from(dismissedToastSigs).slice(-80),
          doms: Array.from(dismissedDomPosSigs).slice(-40),
        }),
      );
    } catch { /* ignore */ }
  }
  loadOverlayDismissState();
  const FUTURES_PT_VAL = {
    MNQ: 2, NQ: 20, MES: 5, ES: 50, MYM: 0.5, YM: 5, M2K: 5, RTY: 50, MGC: 10, GC: 100, MCL: 100, CL: 1000,
  };
  function pointValueFor(sym) {
    if (!sym) return 1;
    const clean = String(sym).split(":").pop().toUpperCase().replace(/[FGHJKMNQUVXZ]\d{1,4}$/, "").replace(/[12]!$/, "");
    return FUTURES_PT_VAL[clean] ?? 1;
  }
  function collectVisibleToastSigs() {
    const sigs = [];
    try {
      const nodes = document.querySelectorAll('[class*="toast"], [role="alert"], [role="status"], [class*="notification"]');
      for (const el of nodes) {
        if (el.closest(".eb-qp-root")) continue;
        const raw = typeof el.innerText === "string" && el.innerText ? el.innerText : (el.textContent || "");
        const txt = raw.replace(/\s+/g, " ").trim();
        if (!txt || txt.length > 260) continue;
        sigs.push(txt);
        const execMatch = /((?:Market|Limit|Trailing\s*stop|Stop(?:\s*loss)?|Take\s*profit)\s+)?order\s+(?:executed|filled)(?:\s+(?:on|for)\s+([A-Z0-9_:.-]+))?.*?\b(Buy|Sell|Bought|Sold)\s+([\d.,]+)(?:\s+[A-Z0-9_:.-]+)?\s*(?:@|at)\s*([\d.,]+)/i.exec(txt);
        if (execMatch) {
          const symMatch = execMatch[2] || "";
          const sideWord = execMatch[3].toLowerCase();
          const dir = sideWord === "buy" || sideWord === "bought" ? "long" : "short";
          const qty = parseTvNum(execMatch[4]);
          const price = parseTvNum(execMatch[5]);
          sigs.push(`${symMatch}:${dir}:${qty ?? ""}:${price ?? ""}`);
        }
        const closeMatch = /position\s+closed.*?(?:@|at)\s*([\d.,]+)/i.exec(txt);
        if (closeMatch) {
          sigs.push(`close:${parseTvNum(closeMatch[1]) ?? ""}:${txt}`);
        }
      }
    } catch { /* ignore */ }
    return sigs;
  }
  function scanExecutionToasts() {
    try {
      const nodes = document.querySelectorAll('[class*="toast"], [role="alert"], [role="status"], [class*="notification"]');
      for (const el of nodes) {
        if (el.closest(".eb-qp-root")) continue;
        const raw = typeof el.innerText === "string" && el.innerText ? el.innerText : (el.textContent || "");
        const txt = raw.replace(/\s+/g, " ").trim();
        if (!txt || txt.length > 260) continue;
        if (dismissedToastSigs.has(txt)) continue;

        const execMatch = /((?:Market|Limit|Trailing\s*stop|Stop(?:\s*loss)?|Take\s*profit)\s+)?order\s+(?:executed|filled)(?:\s+(?:on|for)\s+([A-Z0-9_:.-]+))?.*?\b(Buy|Sell|Bought|Sold)\s+([\d.,]+)(?:\s+[A-Z0-9_:.-]+)?\s*(?:@|at)\s*([\d.,]+)/i.exec(txt);
        if (execMatch) {
          const kindRaw = (execMatch[1] || txt).toLowerCase();
          const symMatch = execMatch[2] || "";
          const sideWord = execMatch[3].toLowerCase();
          const dir = sideWord === "buy" || sideWord === "bought" ? "long" : "short";
          const qty = parseTvNum(execMatch[4]);
          const price = parseTvNum(execMatch[5]);
          const sig = `${symMatch}:${dir}:${qty ?? ""}:${price ?? ""}`;
          knownToastSigs.add(txt);
          knownToastSigs.add(sig);
          if (sig === toastState.lastToastSig || dismissedToastSigs.has(sig)) continue;
          toastState.lastToastSig = sig;
          const sym = symMatch || toastState.instrument || peakTracker.instrument || readTvSymbol();
          const recentClosed = Boolean(peakTracker.key && Date.now() - (peakTracker.closedAt || 0) < 60_000);
          const activeDir = toastState.isOpen ? toastState.direction : (peakTracker.wasOpen || recentClosed ? peakTracker.direction : null);
          const activeQty = toastState.quantity ?? peakTracker.quantity ?? null;
          if (activeDir && activeDir !== dir && price !== null) {
            const toastReason = /trailing\s*stop/i.test(kindRaw)
              ? "trailed-sl"
              : /stop(?:\s*loss)?/i.test(kindRaw)
                ? "sl"
                : /take\s*profit|\btp\b/i.test(kindRaw)
                  ? "tp"
                  : /market|manual|close/i.test(kindRaw)
                    ? "manual"
                    : null;
            const isPartial = Boolean(qty && activeQty && qty < activeQty && toastState.isOpen);
            toastState.exitPrice = price;
            toastState.exitTime = hhmmNow();
            toastState.exitOrderType = isPartial ? "partial" : toastReason;
            toastState.exitQty = qty ?? activeQty;
            toastState.closedAt = Date.now();
            if (!isPartial) toastState.isOpen = false;
          } else if (price !== null) {
            toastState = {
              ...toastState,
              instrument: sym,
              direction: dir,
              entryPrice: price,
              exitPrice: null,
              exitOrderType: null,
              exitQty: null,
              quantity: qty ?? toastState.quantity,
              entryTime: hhmmNow(),
              exitTime: null,
              isOpen: true,
              openedAt: Date.now(),
              closedAt: 0,
            };
          }
          continue;
        }

        const closeMatch = /position\s+closed.*?(?:@|at)\s*([\d.,]+)/i.exec(txt);
        if (closeMatch) {
          const closeSig = `close:${parseTvNum(closeMatch[1]) ?? ""}:${txt}`;
          knownToastSigs.add(txt);
          knownToastSigs.add(closeSig);
          if (closeSig === toastState.lastCloseSig || dismissedToastSigs.has(closeSig)) continue;
          if (toastState.isOpen || peakTracker.wasOpen || (peakTracker.key && Date.now() - (peakTracker.closedAt || 0) < 60_000)) {
            toastState.lastCloseSig = closeSig;
            toastState.exitPrice = parseTvNum(closeMatch[1]);
            toastState.exitTime = hhmmNow();
            toastState.closedAt = Date.now();
            toastState.isOpen = false;
          }
        }
      }
    } catch { /* ignore */ }
  }
  let peakTracker = {
    key: "",
    entryTime: null,
    exitTime: null,
    entryPrice: null,
    exitPrice: null,
    direction: null,
    quantity: null,
    pnl: null,
    maxProfit: null,
    maxProfitPrice: null,
    maxProfitAt: null,
    maxLoss: null,
    maxLossPrice: null,
    maxLossAt: null,
    stopHistory: [],
    lastStopLoss: null,
    pendingSl: null,
    lastTakeProfit: null,
    pendingTp: null,
    exitOrderType: null,
    exitQty: null,
    closedAt: 0,
    instrument: null,
    wasOpen: false,
    lastLivePrice: null,
  };
  let settleStopTimer = 0;
  let dragPointerDown = false;
  const SL_SETTLE_MS = 450;
  document.addEventListener("pointerdown", (ev) => {
    if (!ev.target || !(ev.target instanceof Element) || !ev.target.closest(".eb-qp-root")) {
      dragPointerDown = true;
    }
  }, true);
  const onGlobalPointerRelease = () => {
    if (!dragPointerDown) return;
    dragPointerDown = false;
    if (peakTracker.pendingSl) scheduleStopSettleCheck(SL_SETTLE_MS);
  };
  document.addEventListener("pointerup", onGlobalPointerRelease, true);
  document.addEventListener("pointercancel", onGlobalPointerRelease, true);
  document.addEventListener("mouseup", onGlobalPointerRelease, true);
  window.addEventListener("blur", onGlobalPointerRelease);
  function scheduleStopSettleCheck(delayMs = SL_SETTLE_MS + 60) {
    clearTimeout(settleStopTimer);
    settleStopTimer = setTimeout(() => {
      if (peakTracker.pendingSl) pollTvState();
    }, delayMs);
  }
  let bridgePongReceived = false;
  let bridgeRetryTimer = 0;

  const FUTURES_TICK = {
    MNQ: 0.25, NQ: 0.25, MES: 0.25, ES: 0.25, MYM: 1, YM: 1, M2K: 0.1, RTY: 0.1, MGC: 0.1, GC: 0.1, MCL: 0.01, CL: 0.01,
  };
  function roundToTick(price, sym) {
    if (!Number.isFinite(price)) return null;
    const clean = String(sym || "").split(":").pop().toUpperCase().replace(/[FGHJKMNQUVXZ]\d{1,4}$/, "").replace(/[12]!$/, "");
    const tick = FUTURES_TICK[clean];
    if (tick) return Math.round((Math.round(price / tick) * tick) * 10000) / 10000;
    return price < 10 ? Math.round(price * 10000) / 10000 : Math.round(price * 100) / 100;
  }

  const NY_TIME_FMT = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  function nyTimeParts(ts = Date.now()) {
    const parts = NY_TIME_FMT.formatToParts(typeof ts === "number" ? new Date(ts) : ts);
    const get = (t) => parts.find((p) => p.type === t)?.value ?? "00";
    let hh = get("hour");
    if (hh === "24") hh = "00";
    return {
      hh: hh.padStart(2, "0"),
      mm: get("minute").padStart(2, "0"),
      ss: get("second").padStart(2, "0"),
    };
  }
  function hhmmNow(ts = Date.now()) {
    const { hh, mm } = nyTimeParts(ts);
    return `${hh}:${mm}`;
  }

  const saveWindow = debounce(() => storageSet({ [KEYS.windowState]: { ...win } }), 200);
  const saveSettings = debounce(() => storageSet({ [KEYS.settings]: { ...settings } }), 160);

  /* =====================================================================
   * Theme + appearance
   * ===================================================================== */

  const darkMQ = window.matchMedia?.("(prefers-color-scheme: dark)");

  function embedThemeChoice() {
    return settings.theme === "auto" ? siteTheme : settings.theme;
  }
  function effectiveTheme() {
    const c = embedThemeChoice();
    if (c === "light" || c === "dark") return c;
    return darkMQ?.matches ? "dark" : "light";
  }
  function resolveAccent(theme) {
    if (HEX.test(String(settings.accent))) return settings.accent;
    return (ACCENTS[settings.accent] || ACCENTS.gold)[theme === "dark" ? 1 : 0];
  }

  function applyAppearance() {
    if (!rootEl) return;
    const theme = effectiveTheme();
    const accent = resolveAccent(theme);
    rootEl.setAttribute("data-eb-theme", theme);
    rootEl.style.setProperty("--eb-accent", accent);
    rootEl.style.setProperty("--eb-accent-ink", inkFor(accent));
    rootEl.style.setProperty("--eb-r", `${settings.radius}px`);
    rootEl.style.setProperty("--eb-opacity", String(settings.opacity / 100));
    rootEl.classList.toggle("is-fade-idle", settings.fadeIdle);
    rootEl.classList.toggle("is-reduced", settings.reduceMotion);
    if (sheetBuilt) paintSwatches();
  }

  darkMQ?.addEventListener?.("change", () => {
    if (embedThemeChoice() === "system") applyAppearance();
  });

  function postTheme() {
    const choice = embedThemeChoice();
    if (choice === lastPostedTheme) return;
    lastPostedTheme = choice;
    postToEmbed({ type: "edgebook:theme", theme: choice });
  }
  function postAppearance() {
    const accent = resolveAccent(effectiveTheme());
    if (accent === lastPostedAccent) return;
    lastPostedAccent = accent;
    postToEmbed({ type: "edgebook:appearance", accent });
  }

  /* =====================================================================
   * Embed (Plan Trade iframe)
   * ===================================================================== */

  function buildEmbedUrl() {
    const p = new URLSearchParams();
    if (token) p.set("eb_token", token);
    p.set("eb_theme", embedThemeChoice());
    if (needsFreshEmbedBoot) p.set("eb_fresh", "1");
    return `${ORIGIN}/embed/plan-trade#${p.toString()}`;
  }

  function postToEmbed(payload) {
    if (!iframeEl?.contentWindow) return;
    try {
      iframeEl.contentWindow.postMessage({ source: "edgebook-quick-plan-host", ...payload }, ORIGIN);
    } catch { /* origin not ready */ }
  }

  function postInit() {
    postToEmbed({ type: "edgebook:init", token, theme: embedThemeChoice() });
    lastPostedTheme = embedThemeChoice();
    lastPostedAccent = "";
    postAppearance();
  }
  function postSession() {
    postToEmbed({ type: "edgebook:session", token, theme: embedThemeChoice() });
  }

  function flushCaptures() {
    if (!iframeReady) return;
    for (const item of pendingCaptures.splice(0)) {
      postToEmbed({ type: "edgebook:captured-screenshot", dataUrl: item.dataUrl, fileName: item.fileName });
    }
    for (const vid of pendingVideos.splice(0)) {
      postToEmbed({
        type: "edgebook:recorded-video",
        blob: vid.blob,
        fileName: vid.fileName,
        mimeType: vid.mimeType,
        durationSec: vid.durationSec,
        recordedAt: vid.recordedAt,
      });
    }
    if (lastTvSnapshot) {
      postToEmbed({
        type: "edgebook:tv-trade-state",
        snapshot: lastTvSnapshot,
        sessionId: activeJournalSessionId || undefined,
      });
    }
    postToEmbed({
      type: "edgebook:recording-state",
      active: Boolean(mediaRecorder && mediaRecorder.state !== "inactive") || tabRecActive,
      elapsedSec: recElapsedSec,
    });
  }

  /* =====================================================================
   * TradingView DOM reader (Entry, Buy Stop / Sell Stop, SL, TP, P&L)
   * ===================================================================== */

  function parseTvNum(raw) {
    if (raw == null) return null;
    let cleaned = String(raw).replace(/[,\s$€£₹¥]/g, "").replace(/[−–—]/g, "-");
    const paren = /^\(([^)]+)\)$/.exec(cleaned);
    if (paren) cleaned = `-${paren[1]}`;
    const m = /-?\d+(?:\.\d+)?/.exec(cleaned);
    if (!m) return null;
    const n = Number(m[0]);
    return Number.isFinite(n) ? n : null;
  }

  function readTvSymbol() {
    const selectors = [
      '#header-toolbar-symbol-search [class*="js-button-text"]',
      '#header-toolbar-symbol-search',
      '[data-name="legend-source-title"]',
      '[data-name="symbol-search-dialog-input"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const txt = el?.textContent?.trim();
      if (txt && txt.length <= 24) {
        return txt.split(/[·\s]/)[0]?.trim() || txt;
      }
    }
    const titlePart = (document.title || "").split(/\s+/)[0]?.trim();
    return titlePart && /^[A-Z0-9._!:/-]{2,18}$/i.test(titlePart) ? titlePart : null;
  }

  function readTvDomQuickMetrics() {
    const out = { livePrice: null, qty: null };
    try {
      // Top-left OHLC legend Close price (e.g. "C27,197.75")
      const legend = document.querySelector('[data-name="legend-series-item"], [class*="valuesWrapper"]');
      const legendText = legend?.textContent || "";
      const cMatch = /\bC\s*([0-9,]+\.\d+|[0-9,]+)/i.exec(legendText);
      if (cMatch) out.livePrice = parseTvNum(cMatch[1]);

      // Top-left Buy/Sell quick buttons qty (visible in TradingView chart top-left: SELL | qty | BUY)
      const qtyEl = document.querySelector('[data-name="buy-sell-buttons"] input, [class*="orderButton"] input, [data-name="quantity-input"]');
      if (qtyEl && "value" in qtyEl) {
        const q = parseTvNum(qtyEl.value);
        if (q !== null && q > 0) out.qty = q;
      } else {
        const bsWrap = document.querySelector('[data-name="buy-sell-buttons"], [class*="buySellButtons"]');
        const qtySpan = bsWrap?.querySelector('[class*="quantity"], [class*="qty"]');
        const q = parseTvNum(qtySpan?.textContent);
        if (q !== null && q > 0) out.qty = q;
      }
    } catch { /* ignore */ }
    return out;
  }

  function readTvPanelSnapshot() {
    const snap = {
      instrument: readTvSymbol(),
      direction: null,
      entryPrice: null,
      exitPrice: null,
      stopLoss: null,
      takeProfit: null,
      buyStop: null,
      sellStop: null,
      buyLimit: null,
      sellLimit: null,
      quantity: null,
      pnl: null,
      sourceKind: "header",
      capturedAt: Date.now(),
    };

    const panel =
      document.querySelector('[data-name="bottom-area"]') ||
      document.querySelector('[class*="bottom-widgetbar-content"]') ||
      document.querySelector('[data-name="trading-panel"]');

    const safePnl = (v, refPrices = []) => {
      if (v === null || !Number.isFinite(v)) return null;
      for (const rp of refPrices) {
        if (rp != null && rp > 100 && Math.abs(v - rp) < 1e-4) return null;
      }
      return v;
    };

    if (panel) {
      const activeTabText = (
        panel.querySelector('[role="tab"][aria-selected="true"], [data-active="true"], [class*="tab"][class*="active"]')?.textContent || ""
      ).toLowerCase();
      const skipHistoryPanel = /history|execution|journal|balance|notification/.test(activeTabText);
      const containers = [];
      if (!skipHistoryPanel) {
        const tableCandidates = Array.from(panel.querySelectorAll('table, [role="grid"], [role="table"]'));
        for (const tbl of tableCandidates) {
          if (tbl.closest('[hidden], [aria-hidden="true"], [data-name*="history"], [data-name*="execution"], [data-name*="journal"], [id*="history"], [class*="history"]')) continue;
          containers.push(tbl);
        }
        if (containers.length === 0) {
          containers.push(panel);
        }
      }

      for (const box of containers) {
        const rows = Array.from(box.querySelectorAll('tr, [role="row"], [class*="row-"], [class*="Row-"]')).slice(0, 50);
        let headerRow = rows.find((r) => r.querySelector('th, [role="columnheader"]'));
        if (!headerRow) {
          headerRow = rows.find((r) => {
            const t = (r.textContent || "").toLowerCase();
            return /\bsymbol\b/.test(t) && (/\bside\b/.test(t) || /\bqty\b|\bquantity\b/.test(t));
          });
        }
        let headerCells = headerRow
          ? Array.from(headerRow.querySelectorAll('th, [role="columnheader"], [class*="cell"], td'))
          : [];
        if (headerRow && headerCells.length < 2) {
          headerCells = Array.from(headerRow.children);
        }
        const cols = headerCells.map((c) => (c.textContent || "").replace(/\s+/g, " ").trim().toLowerCase());

        const findBestCol = (patterns, excludeRe = null) => {
          for (const re of patterns) {
            const idx = cols.findIndex((c) => re.test(c) && (!excludeRe || !excludeRe.test(c)));
            if (idx >= 0) return idx;
          }
          return -1;
        };

        const symCol = findBestCol([/symbol|instrument|contract/]);
        const sideCol = findBestCol([/side|direction/]);
        const typeCol = findBestCol([/\btype\b/]);
        const statusCol = findBestCol([/^status$|^state$/]);
        const closeCol = findBestCol([/close\s*time|closing\s*time|exit\s*time|exec.*time|execution\s*id|order\s*id|realized\s*p|commission/]);
        const qtyCol = findBestCol([/^qty$|^quantity$|units|size/]);
        // Prioritize Avg Fill Price and never mistake "Last price" / "Take profit" / "Stop loss" for Entry
        const priceCol = findBestCol(
          [/avg.*fill|avg.*price|fill\s*price|entry\s*price/, /trigger|stop\s*price|limit\s*price/, /^\s*price\s*$/],
          /last\s*price|market\s*price|current\s*price|take\s*profit|stop\s*loss/,
        );
        const slCol = findBestCol([/stop\s*loss|\bsl\b/], /take\s*profit/);
        const tpCol = findBestCol([/take\s*profit|\btp\b/], /stop\s*loss/);
        // Strict PnL column matching: NEVER match "Take profit" or "Unrealized PnL %"
        const pnlCol = findBestCol(
          [/^unrealized\s*p&?n?l$/, /^open\s*p&?n?l$/, /^net\s*p&?n?l$/, /^p&?n?l$/, /(?:unrealized|open|net).*(?:p&?n?l|profit)/],
          /realized|take\s*profit|stop\s*loss|%/,
        );

        // Skip explicit History / Closed Orders / Execution log tables
        if (closeCol >= 0) continue;

        for (const r of rows) {
          if (r === headerRow) continue;
          if (r.closest('[hidden], [aria-hidden="true"], [data-name*="history"], [data-name*="execution"], [data-name*="journal"], [id*="history"], [class*="history"]')) continue;
          let cells = Array.from(r.querySelectorAll('td, [role="gridcell"]')).map((c) => (c.textContent || "").trim());
          if (cells.length < 2) {
            cells = Array.from(r.children).map((c) => (c.textContent || "").trim());
          }
          if (cells.length < 2) continue;
          const rowText = cells.join(" ").toLowerCase();
          if (!rowText || /no\s+(open\s+)?(positions|orders)/.test(rowText) || /\bsymbol\b.*\bside\b/.test(rowText)) continue;

          const statusText = ((statusCol >= 0 ? cells[statusCol] : "") || "").toLowerCase();
          if (statusText && /filled|cancel|reject|inactive|closed|executed/.test(statusText)) continue;
          if (/\b(?:filled|cancelled|canceled|rejected|inactive|closed|executed)\b/.test(rowText)) continue;

          const rowSym = symCol >= 0 ? cells[symCol] : null;
          if (rowSym && !snap.instrument) snap.instrument = rowSym;

          const sideText = ((sideCol >= 0 ? cells[sideCol] : rowText) || "").toLowerCase();
          const typeText = ((typeCol >= 0 ? cells[typeCol] : rowText) || "").toLowerCase();
          const rowQty = qtyCol >= 0 ? parseTvNum(cells[qtyCol]) : null;
          const rowPrice = priceCol >= 0 ? parseTvNum(cells[priceCol]) : null;
          const rowSl = slCol >= 0 ? parseTvNum(cells[slCol]) : null;
          const rowTp = tpCol >= 0 ? parseTvNum(cells[tpCol]) : null;
          const rawRowPnl = pnlCol >= 0 ? parseTvNum(cells[pnlCol]) : null;
          const rowPnl = safePnl(rawRowPnl, [rowTp, rowSl, rowPrice]);

          const isBuy = /\b(buy|long)\b/.test(sideText);
          const isSell = /\b(sell|short)\b/.test(sideText);
          const isStopOrder = /\bstop\b/.test(typeText) && !/\bstop\s*loss\b/.test(typeText);
          const isSlOrder = /\b(stop\s*loss|sl)\b/.test(typeText) || /\bstop\s*loss\b/.test(rowText);
          const isTpOrder = /\b(take\s*profit|tp|limit)\b/.test(typeText);

          // Active position row typically has Unrealized P&L or Side = Long|Short
          if ((pnlCol >= 0 && rowPnl !== null) || /\b(long|short)\b/.test(sideText)) {
            if (isBuy && !snap.direction) snap.direction = "long";
            if (isSell && !snap.direction) snap.direction = "short";
            if (rowPrice !== null && snap.entryPrice === null) snap.entryPrice = rowPrice;
            if (rowSl !== null && snap.stopLoss === null) snap.stopLoss = rowSl;
            if (rowTp !== null && snap.takeProfit === null) snap.takeProfit = rowTp;
            if (rowQty !== null && snap.quantity === null) snap.quantity = Math.abs(rowQty);
            if (rowPnl !== null && snap.pnl === null) snap.pnl = rowPnl;
            snap.sourceKind = "position";
            continue;
          }

          // Working Buy Stop / Sell Stop / Limit / SL / TP orders
          const isLimitOrder = /\blimit\b/.test(typeText) && !/\btake\s*profit\b/.test(typeText);
          if (isStopOrder && rowPrice !== null) {
            if (isBuy && snap.buyStop === null) snap.buyStop = rowPrice;
            else if (isSell && snap.sellStop === null) snap.sellStop = rowPrice;
            if (rowQty !== null && snap.quantity === null) snap.quantity = Math.abs(rowQty);
            if (snap.sourceKind === "header") snap.sourceKind = "order";
          }
          if (isLimitOrder && rowPrice !== null) {
            if (isBuy && snap.buyLimit === null) snap.buyLimit = rowPrice;
            else if (isSell && snap.sellLimit === null) snap.sellLimit = rowPrice;
            if (snap.sourceKind === "header") snap.sourceKind = "order";
          }
          if (isSlOrder && rowPrice !== null && snap.stopLoss === null) {
            snap.stopLoss = rowPrice;
          }
          if (isTpOrder && rowPrice !== null && snap.takeProfit === null) {
            snap.takeProfit = rowPrice;
          }
        }
      }

      // Account summary bar fallback ("Unrealized PnL +26.00") — exclude table percentages
      if (snap.pnl === null && (!activeTabText || !/history|execution|journal/.test(activeTabText))) {
        const panelText = (panel.innerText || panel.textContent || "").replace(/\s+/g, " ");
        const summaryPnlMatch = /Unrealized\s*P&?n?L\s+([−\-+]?[\d,]+(?:\.\d+)?)(?!\s*%)/i.exec(panelText);
        if (summaryPnlMatch) {
          snap.pnl = safePnl(parseTvNum(summaryPnlMatch[1]), [snap.takeProfit, snap.stopLoss, snap.entryPrice]);
        }
      }
    }

    // Order Panel fallback (Buy/Sell ticket when open on the right)
    const ticket = document.querySelector('[data-name="order-panel"], [class*="orderPanel"]');
    if (ticket) {
      const inputs = Array.from(ticket.querySelectorAll("input"));
      for (const inp of inputs) {
        const ctx = (
          (inp.getAttribute("aria-label") || "") +
          " " +
          (inp.closest("label, [class*='field'], [class*='row']")?.textContent || "")
        ).toLowerCase();
        const val = parseTvNum(inp.value);
        if (val === null || val <= 0) continue;
        if (/stop\s*loss|\bsl\b/.test(ctx) && snap.stopLoss === null) snap.stopLoss = val;
        else if (/take\s*profit|\btp\b/.test(ctx) && snap.takeProfit === null) snap.takeProfit = val;
        else if (/\bprice\b/.test(ctx) && snap.entryPrice === null) snap.entryPrice = val;
        else if (/\b(qty|units|quantity)\b/.test(ctx) && snap.quantity === null) snap.quantity = val;
      }
      if (snap.sourceKind === "header" && (snap.stopLoss !== null || snap.takeProfit !== null)) {
        snap.sourceKind = "ticket";
      }
    }

    return snap;
  }

  const CHART_PILL_TEXT_RE = /(?:USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|USDT|USDC)\b|\b(?:Buy|Sell)\s+(?:Stop|Limit)\b|\b(?:Take\s*Profit|Stop\s*Loss)\b/i;

  function collectChartPills() {
    const out = [];
    try {
      const scope =
        document.querySelector('[class*="chart-markup-table"]') ||
        document.querySelector('[class*="chart-container"]') ||
        document.querySelector('.layout__area--center');
      if (!scope) return out;

      const candidates = [];
      const nodes = scope.querySelectorAll('div, span');
      for (const el of nodes) {
        if (el.closest(".eb-qp-root, [data-name='bottom-area'], [data-name='legend-series-item'], [class*='legend']")) continue;
        const raw = el.textContent || "";
        if (!raw || raw.length > 85 || !CHART_PILL_TEXT_RE.test(raw)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.width < 40 || rect.width > 420 || rect.height < 14 || rect.height > 54) continue;
        if (rect.top < 42) continue;
        candidates.push({ el, rect, text: raw.replace(/\s+/g, " ").trim() });
      }

      // Keep the outermost compact pill wrapper (holds both qty badge and USD/order badge)
      const candSet = new Set(candidates.map((c) => c.el));
      const seenY = new Set();
      for (const c of candidates) {
        if (c.el.parentElement && candSet.has(c.el.parentElement)) continue;
        const centerY = Math.round(c.rect.top + c.rect.height / 2);
        if (seenY.has(centerY)) continue;
        seenY.add(centerY);
        out.push({
          el: c.el,
          id: `y_${centerY}`,
          centerY,
          text: c.text,
        });
      }
      out.sort((a, b) => a.centerY - b.centerY);
    } catch { /* ignore */ }
    return out;
  }

  function classifyPillColor(el) {
    try {
      const nodes = [el, ...Array.from(el.children).slice(0, 4)];
      for (const n of nodes) {
        const st = getComputedStyle(n);
        for (const prop of [st.color, st.borderColor, st.backgroundColor]) {
          const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(prop || "");
          if (!m) continue;
          const r = +m[1], g = +m[2], b = +m[3];
          if (r === 255 && g === 255 && b === 255) continue;
          if (r < 40 && g < 40 && b < 40) continue;
          if (g > r + 25 && g > b + 15) return "green";
          if (r > g + 35 && g < 170) return "red";
          if (b > r + 40 && b >= g) return "blue";
        }
      }
    } catch { /* ignore */ }
    return "neutral";
  }

  function hasSolidBadgeFill(el) {
    try {
      const children = Array.from(el.children).slice(0, 3);
      for (const ch of children) {
        const bg = getComputedStyle(ch).backgroundColor || "";
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(bg);
        if (!m) continue;
        const r = +m[1], g = +m[2], b = +m[3], a = m[4] !== undefined ? +m[4] : 1;
        if (a < 0.3) continue;
        // White/light gray badge fills are TP/SL bracket outlines; solid blue/red/green is the active Position pill
        if (r > 235 && g > 235 && b > 235) continue;
        if (b > r + 40 || r > g + 40) return true;
      }
    } catch { /* ignore */ }
    return false;
  }

  function readTvChartPills(pills, coordPrices) {
    const out = {
      isOpen: false,
      direction: null,
      quantity: null,
      pnl: null,
      entryPrice: null,
      stopLoss: null,
      takeProfit: null,
      buyStop: null,
      sellStop: null,
      buyLimit: null,
      sellLimit: null,
      posCenterY: null,
      brackets: [],
    };
    if (!pills.length) return out;

    const parsed = pills.map((p) => {
      const hintEl = [p.el, ...Array.from(p.el.querySelectorAll('[title], [aria-label], [data-name]'))];
      const hintStr = hintEl.map((x) => `${x.getAttribute("title") || ""} ${x.getAttribute("aria-label") || ""} ${x.getAttribute("data-name") || ""}`).join(" ").toLowerCase();
      const usdMatch = /([−\-+]?[\d,]+(?:\.\d+)?)\s*(?:USD|EUR|GBP|INR|JPY|CAD|AUD|CHF|USDT|USDC)\b/i.exec(p.text);
      const usd = usdMatch ? parseTvNum(usdMatch[1]) : null;
      const beforeUsd = usdMatch ? p.text.slice(0, usdMatch.index).trim() : p.text;
      const qtyMatch = /([−\-+]?\d+(?:\.\d+)?)\b/.exec(beforeUsd);
      const rawQtyStr = qtyMatch ? qtyMatch[1] : "";
      const qtyVal = qtyMatch ? parseTvNum(rawQtyStr) : null;
      const hasReverse = /reverse|invert/.test(hintStr);
      const hasClosePos = /close\s*position/.test(hintStr);
      const solidQty = hasSolidBadgeFill(p.el);
      const tone = classifyPillColor(p.el);
      const coordPrice = coordPrices && coordPrices[p.id] != null ? coordPrices[p.id] : null;
      return { ...p, hintStr, usd, rawQtyStr, qtyVal, hasReverse, hasClosePos, solidQty, tone, coordPrice };
    });

    // Pending Stop / Limit order pills on chart (never infer position direction from pending stops alone)
    for (const item of parsed) {
      if (/\bbuy\s*stop\b/i.test(item.text)) {
        if (item.coordPrice != null) out.buyStop = item.coordPrice;
      } else if (/\bsell\s*stop\b/i.test(item.text)) {
        if (item.coordPrice != null) out.sellStop = item.coordPrice;
      } else if (/\bbuy\s*limit\b/i.test(item.text)) {
        if (item.coordPrice != null) out.buyLimit = item.coordPrice;
      } else if (/\bsell\s*limit\b/i.test(item.text)) {
        if (item.coordPrice != null) out.sellLimit = item.coordPrice;
      }
    }

    // Identify Active Position pill (Reverse button / Close position / negative qty / solid qty chip / middle of 3 pills)
    const moneyPills = parsed.filter((x) => x.usd !== null && !/\bbuy\s*stop|\bsell\s*stop|\bbuy\s*limit|\bsell\s*limit/i.test(x.text));
    let posPill =
      moneyPills.find((x) => x.hasReverse || x.hasClosePos || /position/.test(x.hintStr)) ||
      moneyPills.find((x) => x.rawQtyStr.startsWith("-") || x.rawQtyStr.startsWith("−")) ||
      moneyPills.find((x) => x.solidQty) ||
      (moneyPills.length === 3 ? moneyPills[1] : moneyPills.length === 1 && !/\b(?:tp|sl|take\s*profit|stop\s*loss)\b/i.test(moneyPills[0].hintStr + " " + moneyPills[0].text) ? moneyPills[0] : null);

    if (posPill) {
      out.isOpen = true;
      out.posCenterY = posPill.centerY;
      out.pnl = posPill.usd;
      if (posPill.qtyVal !== null && posPill.qtyVal !== 0) {
        out.quantity = Math.abs(posPill.qtyVal);
        if (posPill.qtyVal < 0 || posPill.rawQtyStr.startsWith("-") || posPill.rawQtyStr.startsWith("−")) {
          out.direction = "short";
        } else if (posPill.tone === "blue") {
          out.direction = "long";
        }
      }
      if (posPill.coordPrice !== null) out.entryPrice = posPill.coordPrice;

      for (const br of moneyPills) {
        if (br === posPill) continue;
        out.brackets.push(br);
      }
    }

    return out;
  }

  function pollTvState({ force = false } = {}) {
    const pills = collectChartPills();
    const pillYs = pills.map((p) => ({ id: p.id, centerY: p.centerY }));
    window.postMessage({ source: "edgebook-quick-plan-content", type: "poll-tv", pillYs, force }, "*");

    scanExecutionToasts();
    const domSnap = readTvPanelSnapshot();
    const domMetrics = readTvDomQuickMetrics();
    const b = bridgeSnapshot || {};
    const chartPills = readTvChartPills(pills, b.coordPrices);

    const safePnl = (v, refs) => {
      if (v === null || !Number.isFinite(v)) return null;
      for (const rp of refs) {
        if (rp != null && rp > 100 && Math.abs(v - rp) < 1e-4) return null;
      }
      return v;
    };

    const refInstrument = b.instrument || toastState.instrument || domSnap.instrument || readTvSymbol();
    if (!b.isOpen) {
      if (domSnap.sourceKind === "position") {
        const dSig = `dom:${domSnap.instrument || refInstrument || ""}:${domSnap.direction || ""}:${domSnap.entryPrice ?? ""}`;
        if (dismissedDomPosSigs.has(dSig)) {
          domSnap.sourceKind = "header";
          domSnap.direction = null;
          domSnap.entryPrice = null;
          domSnap.exitPrice = null;
          domSnap.stopLoss = null;
          domSnap.takeProfit = null;
          domSnap.quantity = null;
          domSnap.pnl = null;
        }
      }
      if (chartPills.isOpen) {
        const cSig = `pill:${refInstrument || ""}:${chartPills.direction || ""}:${chartPills.entryPrice ?? ""}`;
        if (dismissedDomPosSigs.has(cSig)) {
          chartPills.isOpen = false;
          chartPills.direction = null;
          chartPills.entryPrice = null;
          chartPills.pnl = null;
          chartPills.stopLoss = null;
          chartPills.takeProfit = null;
          chartPills.brackets = [];
        }
      }
    }
    const chartOrPanelNowOpen = Boolean(chartPills.isOpen || domSnap.sourceKind === "position");
    if (
      toastState.isOpen &&
      !b.isOpen &&
      !chartOrPanelNowOpen &&
      ((b.closedAt && b.closedAt >= toastState.openedAt) ||
        (bridgeSnapshot && Date.now() - toastState.openedAt > 2000) ||
        (peakTracker.sawChartOrPanelOpen && Date.now() - toastState.openedAt > 600) ||
        (!bridgeSnapshot && Date.now() - toastState.openedAt > 4000))
    ) {
      toastState.isOpen = false;
    }
    const toastClosedNow = Boolean(!toastState.isOpen && toastState.exitPrice != null && toastState.closedAt > 0 && toastState.closedAt >= toastState.openedAt && !chartPills.isOpen && domSnap.sourceKind !== "position");
    const isOpen = toastClosedNow ? false : Boolean(b.isOpen || toastState.isOpen || domSnap.sourceKind === "position" || chartPills.isOpen);
    let direction = b.direction || chartPills.direction || toastState.direction || domSnap.direction;
    const quantity = b.quantity ?? chartPills.quantity ?? toastState.quantity ?? domSnap.quantity ?? domMetrics.qty;
    const livePrice = b.livePrice ?? domMetrics.livePrice;

    // Infer direction from chart pill geometry if bracket pills exist and direction isn't explicit yet
    if (!direction && isOpen && chartPills.posCenterY != null && chartPills.brackets.length > 0) {
      const tpCand = chartPills.brackets.find((br) => br.tone === "green" || (br.usd !== null && br.usd > 0));
      const slCand = chartPills.brackets.find((br) => br.tone === "red" || (br.usd !== null && br.usd < 0));
      if (tpCand) direction = tpCand.centerY < chartPills.posCenterY ? "long" : "short";
      else if (slCand) direction = slCand.centerY > chartPills.posCenterY ? "long" : "short";
    }

    const domTradeAllowed = domSnap.sourceKind === "position";
    let entryPrice = b.entryPrice ?? chartPills.entryPrice ?? toastState.entryPrice ?? (domTradeAllowed ? domSnap.entryPrice : null);
    let stopLoss = b.stopLoss ?? chartPills.stopLoss ?? toastState.stopLoss ?? (domTradeAllowed ? domSnap.stopLoss : null);
    let takeProfit = b.takeProfit ?? chartPills.takeProfit ?? toastState.takeProfit ?? (domTradeAllowed ? domSnap.takeProfit : null);
    const buyStop = b.buyStop ?? chartPills.buyStop ?? domSnap.buyStop;
    const sellStop = b.sellStop ?? chartPills.sellStop ?? domSnap.sellStop;
    const buyLimit = b.buyLimit ?? chartPills.buyLimit ?? domSnap.buyLimit;
    const sellLimit = b.sellLimit ?? chartPills.sellLimit ?? domSnap.sellLimit;

    // Only keep P&L when a trade is actually active or tracked in peakTracker (never leak account Realized PnL into a fresh popup)
    const hasTrackedTrade = isOpen || Boolean(peakTracker.key) || Boolean(b.entryPrice != null || b.exitPrice != null || toastState.entryPrice != null || toastState.exitPrice != null);
    let pnl = hasTrackedTrade
      ? safePnl(chartPills.pnl, [takeProfit, stopLoss, entryPrice]) ??
        safePnl(b.pnl, [takeProfit, stopLoss, entryPrice]) ??
        safePnl(domSnap.pnl, [takeProfit, stopLoss, entryPrice])
      : null;

    // If Paper Trading panel is closed & coordinateToPrice unavailable, reconstruct Entry from LivePrice + Chart Pill P&L
    const ptVal = pointValueFor(refInstrument);
    if (isOpen && entryPrice === null && livePrice !== null && pnl !== null && direction && quantity) {
      const ptsFromEntry = pnl / (quantity * ptVal);
      const rawEntry = direction === "long" ? (livePrice - ptsFromEntry) : (livePrice + ptsFromEntry);
      entryPrice = roundToTick(rawEntry, refInstrument);
    }

    // Resolve SL & TP from chart bracket pills even when Paper Trading bottom panel is CLOSED (handles trailed SL into profit too!)
    if (isOpen && chartPills.brackets.length > 0) {
      for (const br of chartPills.brackets) {
        const aboveEntry = chartPills.posCenterY != null && br.centerY < chartPills.posCenterY;
        const isLongDir = direction === "long";
        const favorableSide = isLongDir ? aboveEntry : !aboveEntry;
        const inferredPrice =
          br.coordPrice ??
          (entryPrice !== null && br.usd !== null && direction && quantity
            ? roundToTick(
                entryPrice + (isLongDir ? 1 : -1) * (br.usd / (quantity * ptVal)),
                refInstrument,
              )
            : null);

        if (br.tone === "red" || (!favorableSide && br.usd !== null && br.usd < 0) || /stop\s*loss|\bsl\b/.test(br.hintStr)) {
          if (stopLoss === null && inferredPrice !== null) stopLoss = inferredPrice;
          else if (br.usd !== null && stopLoss === null && br.coordPrice !== null) stopLoss = br.coordPrice;
        } else if (br.tone === "green" || /take\s*profit|\btp\b/.test(br.hintStr)) {
          if (takeProfit === null && inferredPrice !== null) takeProfit = inferredPrice;
        } else if (favorableSide && br.usd !== null) {
          // If trailed SL moved into profit on same favorable side as TP, closer pill is SL and farther is TP
          const sameSideOthers = chartPills.brackets.filter((o) => o !== br && ((chartPills.posCenterY != null && o.centerY < chartPills.posCenterY) === aboveEntry));
          const closerThanOther = sameSideOthers.some((o) => Math.abs(o.centerY - chartPills.posCenterY) > Math.abs(br.centerY - chartPills.posCenterY));
          if (closerThanOther) {
            if (stopLoss === null && inferredPrice !== null) stopLoss = inferredPrice;
          } else if (takeProfit === null && inferredPrice !== null) {
            takeProfit = inferredPrice;
          }
        }
      }
    }

    const snap = {
      instrument: refInstrument,
      direction,
      entryPrice,
      exitPrice: isOpen ? null : (b.exitPrice ?? toastState.exitPrice ?? domSnap.exitPrice),
      exitOrderType: isOpen ? null : (b.exitOrderType ?? toastState.exitOrderType ?? null),
      exitQty: isOpen ? null : (b.exitQty ?? toastState.exitQty ?? null),
      partialExits: Array.isArray(b.partialExits) ? b.partialExits : undefined,
      linkedHedges: Array.isArray(b.linkedHedges) ? b.linkedHedges : undefined,
      realizedPnl: typeof b.realizedPnl === "number" ? b.realizedPnl : null,
      unrealizedPnl: typeof b.unrealizedPnl === "number" ? b.unrealizedPnl : null,
      netExposure: b.netExposure ?? null,
      entryAt: typeof b.entryAt === "number" ? b.entryAt : null,
      stopLoss,
      takeProfit,
      buyStop,
      sellStop,
      buyLimit,
      sellLimit,
      quantity,
      pnl,
      livePrice,
      isOpen,
      sourceKind: b.sourceKind && b.sourceKind !== "bridge" ? b.sourceKind : (b.isOpen || toastState.isOpen || chartPills.isOpen) ? "position" : domSnap.sourceKind,
      maxProfit: null,
      maxProfitPrice: null,
      maxProfitAt: null,
      maxLoss: null,
      maxLossPrice: null,
      maxLossAt: null,
      stopHistory: [],
      closedAt: isOpen ? null : (b.closedAt ?? null),
      capturedAt: Date.now(),
    };

    if (snap.livePrice !== null) peakTracker.lastLivePrice = snap.livePrice;

    // Live P&L fallback from Entry + Live/Exit price + Qty + Instrument multiplier
    const markPrice = snap.isOpen ? snap.livePrice : (snap.exitPrice ?? snap.livePrice);
    if (snap.pnl === null && snap.entryPrice !== null && markPrice !== null && snap.direction && snap.quantity) {
      const diff = snap.direction === "long" ? (markPrice - snap.entryPrice) : (snap.entryPrice - markPrice);
      snap.pnl = Math.round(diff * snap.quantity * ptVal * 100) / 100;
    }

    // Track Peak Profit (MFE), Max Loss (MAE), and settled SL1->SL2->SL3 trails (including Buy/Sell Stop used as SL) while position is open
    const effectiveSl =
      snap.stopLoss ??
      (snap.direction === "long"
        ? snap.sellStop
        : snap.direction === "short"
          ? snap.buyStop
          : null);
    const nowMs = Date.now();
    const posKey = `${snap.instrument || ""}:${snap.direction || ""}:${snap.entryPrice ?? ""}`;
    if (snap.isOpen && (snap.entryPrice !== null || snap.pnl !== null)) {
      if (peakTracker.key !== posKey && snap.entryPrice !== null) {
        if (toastState.exitPrice != null) {
          toastState.exitPrice = null;
          toastState.exitTime = null;
        }
        const initStops = [];
        if (effectiveSl !== null) initStops.push({ kind: "sl", price: effectiveSl, at: nowMs });
        if (snap.takeProfit !== null) initStops.push({ kind: "tp", price: snap.takeProfit, at: nowMs });
        peakTracker = {
          key: posKey,
          entryTime: toastState.entryTime || hhmmNow(snap.entryAt || nowMs),
          openedAt: snap.entryAt || nowMs,
          exitTime: null,
          entryPrice: snap.entryPrice,
          exitPrice: null,
          direction: snap.direction,
          quantity: snap.quantity,
          pnl: snap.pnl,
          maxProfit: snap.pnl !== null && snap.pnl > 0 ? Math.round(snap.pnl * 100) / 100 : null,
          maxProfitPrice: snap.pnl !== null && snap.pnl > 0 ? (snap.livePrice ?? snap.entryPrice) : null,
          maxProfitAt: snap.pnl !== null && snap.pnl > 0 ? nowMs : null,
          maxLoss: snap.pnl !== null && snap.pnl < 0 ? Math.round(Math.abs(snap.pnl) * 100) / 100 : null,
          maxLossPrice: snap.pnl !== null && snap.pnl < 0 ? (snap.livePrice ?? snap.entryPrice) : null,
          maxLossAt: snap.pnl !== null && snap.pnl < 0 ? nowMs : null,
          stopHistory: initStops,
          lastStopLoss: effectiveSl,
          pendingSl: null,
          lastTakeProfit: snap.takeProfit,
          pendingTp: null,
          exitOrderType: null,
          exitQty: null,
          closedAt: 0,
          instrument: snap.instrument,
          sawChartOrPanelOpen: chartOrPanelNowOpen,
          wasOpen: true,
          lastLivePrice: snap.livePrice ?? peakTracker.lastLivePrice,
        };
      } else {
        peakTracker.wasOpen = true;
        if (chartOrPanelNowOpen) peakTracker.sawChartOrPanelOpen = true;
        if (snap.entryPrice !== null) peakTracker.entryPrice = snap.entryPrice;
        if (snap.direction) peakTracker.direction = snap.direction;
        if (snap.quantity) peakTracker.quantity = snap.quantity;
        if (snap.pnl !== null) peakTracker.pnl = snap.pnl;
        if (effectiveSl !== null) {
          const prevSl = peakTracker.lastStopLoss;
          const slEps = Math.max(1e-4, Math.abs(effectiveSl) * 1e-6);
          if (prevSl === null) {
            peakTracker.stopHistory = [...peakTracker.stopHistory, { kind: "sl", price: effectiveSl, at: nowMs }];
            peakTracker.lastStopLoss = effectiveSl;
            peakTracker.pendingSl = null;
          } else if (Math.abs(prevSl - effectiveSl) <= slEps) {
            // Back to already-recorded stop — discard any transient drag candidate
            peakTracker.pendingSl = null;
          } else if (peakTracker.pendingSl && Math.abs(peakTracker.pendingSl.price - effectiveSl) <= slEps) {
            // Commit only once pointer is released and final price stays settled for SL_SETTLE_MS
            if (!dragPointerDown && nowMs - peakTracker.pendingSl.changedAt >= SL_SETTLE_MS) {
              const committed = peakTracker.pendingSl;
              peakTracker.pendingSl = null;
              const lastEntry = peakTracker.stopHistory[peakTracker.stopHistory.length - 1];
              if (!lastEntry || Math.abs(lastEntry.price - committed.price) > slEps) {
                peakTracker.stopHistory = [...peakTracker.stopHistory, { kind: "sl", price: committed.price, at: committed.changedAt }];
              }
              peakTracker.lastStopLoss = committed.price;
            }
          } else {
            // New drag position seen — stage in pendingSl without committing mid-drag ticks
            peakTracker.pendingSl = { price: effectiveSl, changedAt: nowMs };
            scheduleStopSettleCheck(SL_SETTLE_MS + 60);
          }
        }
        if (snap.takeProfit !== null) {
          const prevTp = peakTracker.lastTakeProfit;
          const tpEps = Math.max(1e-4, Math.abs(snap.takeProfit) * 1e-6);
          if (prevTp === null) {
            peakTracker.stopHistory = [...peakTracker.stopHistory, { kind: "tp", price: snap.takeProfit, at: nowMs }];
            peakTracker.lastTakeProfit = snap.takeProfit;
            peakTracker.pendingTp = null;
          } else if (Math.abs(prevTp - snap.takeProfit) <= tpEps) {
            peakTracker.pendingTp = null;
          } else if (peakTracker.pendingTp && Math.abs(peakTracker.pendingTp.price - snap.takeProfit) <= tpEps) {
            if (!dragPointerDown && nowMs - peakTracker.pendingTp.changedAt >= SL_SETTLE_MS) {
              const committed = peakTracker.pendingTp;
              peakTracker.pendingTp = null;
              const lastTpEntry = [...peakTracker.stopHistory].reverse().find((x) => x.kind === "tp");
              if (!lastTpEntry || Math.abs(lastTpEntry.price - committed.price) > tpEps) {
                peakTracker.stopHistory = [...peakTracker.stopHistory, { kind: "tp", price: committed.price, at: committed.changedAt }];
              }
              peakTracker.lastTakeProfit = committed.price;
            }
          } else {
            peakTracker.pendingTp = { price: snap.takeProfit, changedAt: nowMs };
            scheduleStopSettleCheck(SL_SETTLE_MS + 60);
          }
        }
        if (snap.pnl !== null && snap.pnl > 0 && (peakTracker.maxProfit === null || snap.pnl > peakTracker.maxProfit)) {
          peakTracker.maxProfit = Math.round(snap.pnl * 100) / 100;
          peakTracker.maxProfitPrice = snap.livePrice ?? peakTracker.lastLivePrice ?? snap.entryPrice;
          peakTracker.maxProfitAt = nowMs;
        }
        if (snap.pnl !== null && snap.pnl < 0 && (peakTracker.maxLoss === null || Math.abs(snap.pnl) > peakTracker.maxLoss)) {
          peakTracker.maxLoss = Math.round(Math.abs(snap.pnl) * 100) / 100;
          peakTracker.maxLossPrice = snap.livePrice ?? peakTracker.lastLivePrice ?? snap.entryPrice;
          peakTracker.maxLossAt = nowMs;
        }
      }
    } else {
      // If a tracked open position just closed with a genuine execution fill, emit ONE closing snapshot
      // for the active session, then immediately wipe peakTracker so it can NEVER resurrect later.
      const trackedOpenJustClosed = Boolean(peakTracker.wasOpen && (b.exitPrice != null || toastState.exitPrice != null));
      const closeOpenedAt = peakTracker.openedAt || b.entryAt || null;
      const closeEntryTime = toastState.entryTime || peakTracker.entryTime || (closeOpenedAt ? hhmmNow(closeOpenedAt) : null);
      const closeClosedAt = b.closedAt || toastState.closedAt || Date.now();
      const closeExitPrice = b.exitPrice ?? toastState.exitPrice ?? null;
      const closeExitTime = toastState.exitTime || hhmmNow(closeClosedAt);
      const closeStopLoss = peakTracker.lastStopLoss ?? snap.stopLoss;
      const closeTakeProfit = peakTracker.lastTakeProfit ?? snap.takeProfit;
      const closeStopHistory = Array.isArray(peakTracker.stopHistory) ? peakTracker.stopHistory.slice() : [];
      const closeDirection = snap.direction || peakTracker.direction || null;
      const closeEntryPrice = snap.entryPrice ?? peakTracker.entryPrice ?? null;
      const closeQty = snap.quantity ?? peakTracker.quantity ?? null;
      const closeMaxProfit = peakTracker.maxProfit;
      const closeMaxProfitPrice = peakTracker.maxProfitPrice;
      const closeMaxProfitAt = peakTracker.maxProfitAt;
      const closeMaxLoss = peakTracker.maxLoss;
      const closeMaxLossPrice = peakTracker.maxLossPrice;
      const closeMaxLossAt = peakTracker.maxLossAt;
      const closePnl =
        b.pnl ??
        (closeEntryPrice !== null && closeExitPrice !== null && closeDirection && closeQty
          ? Math.round((closeDirection === "long" ? closeExitPrice - closeEntryPrice : closeEntryPrice - closeExitPrice) * closeQty * ptVal * 100) / 100
          : peakTracker.pnl);

      peakTracker = {
        key: "",
        entryTime: null,
        openedAt: 0,
        exitTime: null,
        entryPrice: null,
        exitPrice: null,
        direction: null,
        quantity: null,
        pnl: null,
        maxProfit: null,
        maxProfitPrice: null,
        maxProfitAt: null,
        maxLoss: null,
        maxLossPrice: null,
        maxLossAt: null,
        stopHistory: [],
        lastStopLoss: null,
        pendingSl: null,
        lastTakeProfit: null,
        pendingTp: null,
        exitOrderType: null,
        exitQty: null,
        closedAt: 0,
        instrument: null,
        sawChartOrPanelOpen: false,
        wasOpen: false,
        lastLivePrice: peakTracker.lastLivePrice,
      };

      if (trackedOpenJustClosed && closeExitPrice !== null) {
        snap.justClosed = true;
        snap.sourceKind = "position";
        snap.direction = closeDirection;
        snap.entryPrice = closeEntryPrice;
        snap.exitPrice = closeExitPrice;
        snap.quantity = closeQty;
        snap.stopLoss = closeStopLoss;
        snap.takeProfit = closeTakeProfit;
        snap.pnl = closePnl;
        snap.realizedPnl = typeof b.realizedPnl === "number" ? b.realizedPnl : closePnl;
        snap.unrealizedPnl = 0;
        snap.entryTime = closeEntryTime;
        snap.exitTime = closeExitTime;
        snap.entryAt = closeOpenedAt;
        snap.closedAt = closeClosedAt;
        snap.maxProfit = closeMaxProfit;
        snap.maxProfitPrice = closeMaxProfitPrice;
        snap.maxProfitAt = closeMaxProfitAt;
        snap.maxLoss = closeMaxLoss;
        snap.maxLossPrice = closeMaxLossPrice;
        snap.maxLossAt = closeMaxLossAt;
        snap.stopHistory = closeStopHistory;
      } else {
        snap.justClosed = false;
        snap.direction = null;
        snap.entryPrice = null;
        snap.exitPrice = null;
        snap.exitOrderType = null;
        snap.exitQty = null;
        snap.partialExits = undefined;
        snap.linkedHedges = undefined;
        snap.realizedPnl = null;
        snap.unrealizedPnl = null;
        snap.netExposure = null;
        snap.stopLoss = null;
        snap.takeProfit = null;
        snap.quantity = null;
        snap.pnl = null;
        snap.entryAt = null;
        snap.closedAt = null;
      }
    }

    if (snap.isOpen) {
      snap.justClosed = false;
      snap.entryTime = toastState.entryTime || peakTracker.entryTime;
      snap.entryAt = peakTracker.openedAt || snap.entryAt || null;
      snap.exitTime = null;
      snap.maxProfit = peakTracker.maxProfit;
      snap.maxProfitPrice = peakTracker.maxProfitPrice;
      snap.maxProfitAt = peakTracker.maxProfitAt;
      snap.maxLoss = peakTracker.maxLoss;
      snap.maxLossPrice = peakTracker.maxLossPrice;
      snap.maxLossAt = peakTracker.maxLossAt;
      snap.stopHistory = peakTracker.stopHistory;
    } else if (!snap.justClosed) {
      snap.entryTime = null;
      snap.exitTime = null;
      snap.maxProfit = null;
      snap.maxProfitPrice = null;
      snap.maxProfitAt = null;
      snap.maxLoss = null;
      snap.maxLossPrice = null;
      snap.maxLossAt = null;
      snap.stopHistory = [];
    }

    const { capturedAt: _ts, livePrice: _lp, ...comparable } = snap;
    const hash = JSON.stringify(comparable);
    if (hash === lastTvHash) return;
    lastTvHash = hash;
    lastTvSnapshot = snap.isOpen ? snap : null;
    if (iframeReady && win.open) {
      postToEmbed({
        type: "edgebook:tv-trade-state",
        snapshot: snap,
        sessionId: activeJournalSessionId || undefined,
      });
    }
  }

  // React immediately when TradingView renders an execution toast/notification (before auto-dismiss)
  try {
    let toastObsTimer = 0;
    const toastObs = new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (!(n instanceof Element) || n.closest(".eb-qp-root")) continue;
          const cls = String(n.className || "");
          const role = n.getAttribute("role") || "";
          if (/toast|notification/i.test(cls) || role === "alert" || role === "status" || n.querySelector?.('[class*="toast"], [role="alert"], [role="status"], [class*="notification"]')) {
            clearTimeout(toastObsTimer);
            toastObsTimer = setTimeout(() => pollTvState(), 25);
            return;
          }
        }
      }
    });
    const obsTarget = document.body || document.documentElement;
    if (obsTarget) toastObs.observe(obsTarget, { childList: true, subtree: true });
  } catch { /* ignore */ }

  // Ask background worker to inject MAIN-world bridge via scripting.executeScript (CSP-safe in Safari)
  void send({ type: "EDGEBOOK_ENSURE_PAGE_BRIDGE" });
  bridgeRetryTimer = setTimeout(() => {
    if (!bridgePongReceived) void send({ type: "EDGEBOOK_ENSURE_PAGE_BRIDGE" });
  }, 1500);

  window.addEventListener("message", (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== "edgebook-tv-page-bridge") return;
    if (ev.data.type === "bridge-pong") {
      bridgePongReceived = true;
      clearTimeout(bridgeRetryTimer);
    } else if (ev.data.type === "tv-state" && ev.data.snapshot) {
      bridgePongReceived = true;
      if ((ev.data.snapshot.resetToken || 0) < overlayResetSeq) return;
      if (tvDismissedAt && ev.data.snapshot.capturedAt && ev.data.snapshot.capturedAt <= tvDismissedAt) return;
      bridgeSnapshot = ev.data.snapshot;
      pollTvState();
    }
  });

  const scheduleTvPoll = debounce(pollTvState, 50);
  const tvObserver = new MutationObserver(() => {
    scanExecutionToasts();
    if (win.open || isRecActive() || toastState.isOpen || peakTracker.wasOpen || /^\/chart/.test(location.pathname)) {
      scheduleTvPoll();
    }
  });
  if (document.body) {
    tvObserver.observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  setInterval(() => {
    if (win.open || isRecActive() || peakTracker.wasOpen || /^\/chart/.test(location.pathname)) {
      pollTvState();
    }
  }, 1000);

  /* =====================================================================
   * Screen recorder (button + shortcut -> attached to active trade)
   * ===================================================================== */

  function fmtRecTimer(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function pickRecorderMime() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    const candidates = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm;codecs=vp9",
      "video/webm;codecs=vp8",
      "video/webm",
      "video/mp4",
    ];
    return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";
  }

  function stopMediaTracks() {
    if (recStream) {
      for (const t of recStream.getTracks()) t.stop();
      recStream = null;
    }
    if (micStream) {
      for (const t of micStream.getTracks()) t.stop();
      micStream = null;
    }
  }

  function stopMicRelay() {
    if (!micRelay) return;
    try { micRelay.proc?.disconnect(); } catch { /* ignore */ }
    try { micRelay.src?.disconnect(); } catch { /* ignore */ }
    try { void micRelay.ctx?.close(); } catch { /* ignore */ }
    try { micRelay.port?.disconnect(); } catch { /* ignore */ }
    if (micRelay.stream) {
      for (const t of micRelay.stream.getTracks()) t.stop();
    }
    micRelay = null;
  }

  async function startMicRelay() {
    stopMicRelay();
    if (!navigator.mediaDevices?.getUserMedia || !api.runtime?.connect) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
      const Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!Ctx) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }
      const ctx = new Ctx({ sampleRate: 48000 });
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      const port = api.runtime.connect({ name: "eb-offscreen-mic" });
      proc.onaudioprocess = (ev) => {
        const f32 = ev.inputBuffer.getChannelData(0);
        const samples = new Array(f32.length);
        for (let i = 0; i < f32.length; i++) {
          const s = Math.max(-1, Math.min(1, f32[i]));
          samples[i] = Math.round(s * 32767);
        }
        try { port.postMessage({ type: "mic-pcm", samples }); } catch { /* ignore */ }
      };
      src.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      micRelay = { stream, ctx, src, proc, port };
      return true;
    } catch {
      return false;
    }
  }

  function base64ToBlob(b64, mimeType) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: mimeType });
  }

  function isRecActive() {
    return Boolean(mediaRecorder && mediaRecorder.state !== "inactive") || tabRecActive;
  }

  function emitRecorderState() {
    const active = isRecActive();
    renderTitlebar();
    if (iframeReady) {
      postToEmbed({ type: "edgebook:recording-state", active, elapsedSec: recElapsedSec });
    }
  }

  function stopRecording() {
    clearInterval(recTimer);
    recTimer = 0;
    if (tabRecActive) {
      stopMicRelay();
      void send({ type: "EDGEBOOK_TAB_CAPTURE_STOP" });
      return;
    }
    if (mediaRecorder && mediaRecorder.state !== "inactive") {
      try { mediaRecorder.stop(); } catch { /* ignore */ }
    }
    stopMediaTracks();
  }

  let finishAfterStop = false;

  async function startRecording() {
    if (isRecActive()) {
      stopRecording();
      return;
    }
    discardRecording = false;
    finishAfterStop = false;
    // In Brave/Chrome, prefer chrome.tabCapture + offscreen recorder (zero "Sharing this tab... Stop sharing" top bar)
    if (!IS_SAFARI) {
      tabRecB64Parts = [];
      recStartAt = Date.now();
      recElapsedSec = 0;
      const started = await send({ type: "EDGEBOOK_TAB_CAPTURE_START" });
      if (started?.ok && started.mode === "tabCapture") {
        tabRecActive = true;
        const hasVoice = started.hasMic || (await startMicRelay());
        emitRecorderState();
        toast(hasVoice ? `Recording screen + voice · ${hhmmNow()} NY` : `Recording screen · ${hhmmNow()} NY`);
        return;
      }
      stopMicRelay();
    }

    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
      toast("Screen recording isn’t supported in this browser", "error");
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 15, max: 20 } },
        preferCurrentTab: true,
        audio: false,
      });

      // Capture microphone voice alongside screen video (gracefully falls back to video-only if denied)
      let voiceStream = null;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          voiceStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false,
          });
        } catch { /* mic denied or unavailable */ }
      }

      recStream = displayStream;
      micStream = voiceStream;
      const combined = new MediaStream([
        ...displayStream.getVideoTracks(),
        ...(voiceStream ? voiceStream.getAudioTracks() : []),
      ]);

      recChunks = [];
      recStartAt = Date.now();
      recElapsedSec = 0;

      const mime = pickRecorderMime();
      const opts = mime
        ? { mimeType: mime, videoBitsPerSecond: 750_000, audioBitsPerSecond: 64_000 }
        : { videoBitsPerSecond: 750_000, audioBitsPerSecond: 64_000 };
      const recorder = new MediaRecorder(combined, opts);
      mediaRecorder = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
      };

      recorder.onstop = () => {
        clearInterval(recTimer);
        recTimer = 0;
        const durationSec = Math.max(1, Math.round((Date.now() - recStartAt) / 1000));
        const finalMime = recorder.mimeType || mime || "video/webm";
        const blob = new Blob(recChunks, { type: finalMime });
        recChunks = [];
        mediaRecorder = null;
        recElapsedSec = 0;
        stopMediaTracks();
        emitRecorderState();

        if (discardRecording) {
          discardRecording = false;
          finishAfterStop = false;
          return;
        }
        if (blob.size > 0) {
          const ny = nyTimeParts(recStartAt || Date.now());
          const ext = finalMime.includes("mp4") ? "mp4" : "webm";
          const fileName = `TradingView ${ny.hh}.${ny.mm}.${ny.ss} NY.${ext}`;
          pendingVideos.push({ blob, fileName, mimeType: finalMime, durationSec, recordedAt: Date.now() });
          if (!finishAfterStop) {
            createWindow();
            ensureIframe();
            setOpen(true);
          }
          flushCaptures();
          if (!finishAfterStop) toast("Recording attached to trade");
        }
        finishAfterStop = false;
      };

      for (const track of displayStream.getVideoTracks()) {
        track.addEventListener("ended", () => stopRecording());
      }

      recorder.start(1000);
      recTimer = setInterval(() => {
        recElapsedSec = Math.max(0, Math.floor((Date.now() - recStartAt) / 1000));
        emitRecorderState();
      }, 1000);
      emitRecorderState();
      toast(voiceStream ? `Recording screen + voice · ${hhmmNow()} NY` : `Recording screen (mic off) · ${hhmmNow()} NY`);
    } catch (err) {
      stopMediaTracks();
      mediaRecorder = null;
      emitRecorderState();
      const msg = String(err?.name || err?.message || "");
      if (!/AbortError|NotAllowedError/i.test(msg)) {
        toast("Couldn’t start screen recording", "error");
      }
    }
  }

  function toggleRecording() {
    if (isRecActive()) stopRecording();
    else void startRecording();
  }

  function setLoad(state) {
    loadState = state;
    rootEl?.setAttribute("data-load", state);
  }

  function loadIframe() {
    if (!iframeEl) return;
    iframeReady = false;
    clearTimeout(loadTimer);
    if (!navigator.onLine) {
      setLoad("error");
      updateErrorCopy();
      return;
    }
    setLoad("loading");
    iframeEl.src = buildEmbedUrl();
    loadTimer = setTimeout(() => {
      if (loadState === "loading") {
        setLoad("error");
        updateErrorCopy();
      }
    }, 12000);
  }

  function ensureIframe() {
    createWindow();
    if (!iframeEl.getAttribute("src")) loadIframe();
  }

  function updateErrorCopy() {
    if (!errorSubEl) return;
    errorSubEl.textContent = navigator.onLine
      ? "Check your connection, or open Edgebook in a tab and try again."
      : "You’re offline. Quick Plan reconnects automatically.";
  }

  window.addEventListener("online", () => {
    if (loadState === "error" && iframeEl) loadIframe();
    updateStatus();
  });
  window.addEventListener("offline", updateStatus);

  /* =====================================================================
   * Window layout, drag, resize, snap
   * ===================================================================== */

  function clampPos(left, top, w, h) {
    const m = 8;
    const l = left == null ? innerWidth - w - 22 : left;
    return {
      left: Math.round(Math.max(m, Math.min(innerWidth - w - m, l))),
      top: Math.round(Math.max(m, Math.min(innerHeight - h - m, top ?? 76))),
    };
  }

  function layout() {
    if (!rootEl) return;
    const w = clamp(win.width, MIN_W, Math.max(MIN_W, innerWidth - 16));
    const hgt = clamp(win.height, MIN_H, Math.max(MIN_H, innerHeight - 16));
    rootEl.classList.toggle("is-open", Boolean(win.open));
    rootEl.classList.toggle("is-minimized", Boolean(win.minimized));
    if (win.minimized) {
      rootEl.style.width = "";
      rootEl.style.height = "";
    } else {
      rootEl.style.width = `${w}px`;
      rootEl.style.height = `${hgt}px`;
    }
    const bw = win.minimized ? rootEl.offsetWidth || 190 : w;
    const bh = win.minimized ? PILL_H : hgt;
    const p = clampPos(win.left, win.top, bw, bh);
    win.left = p.left;
    win.top = p.top;
    rootEl.style.translate = `${p.left}px ${p.top}px`;
  }

  function animateSize() {
    if (!rootEl || settings.reduceMotion) return;
    rootEl.classList.add("is-size-anim");
    clearTimeout(sizeAnimTimer);
    sizeAnimTimer = setTimeout(() => rootEl?.classList.remove("is-size-anim"), 420);
  }

  function snapToCorner(w, hgt) {
    const m = 20;
    const topM = 64;
    const corners = [
      [m, topM],
      [innerWidth - w - m, topM],
      [m, innerHeight - hgt - m],
      [innerWidth - w - m, innerHeight - hgt - m],
    ];
    let best = null;
    let bd = Infinity;
    for (const c of corners) {
      const d = Math.hypot(win.left - c[0], win.top - c[1]);
      if (d < bd) { bd = d; best = c; }
    }
    if (best && bd < 18) {
      const p = clampPos(best[0], best[1], w, hgt);
      win.left = p.left;
      win.top = p.top;
      rootEl.classList.add("is-snapping");
      rootEl.style.translate = `${p.left}px ${p.top}px`;
      setTimeout(() => rootEl?.classList.remove("is-snapping"), 460);
    }
  }

  function startDrag(e, handle, { clickToRestore = false } = {}) {
    if (e.button !== 0 || e.target.closest("button, input, a")) return;
    const sx = e.clientX;
    const sy = e.clientY;
    const ol = win.left;
    const ot = win.top;
    const w = rootEl.offsetWidth;
    const hgt = rootEl.offsetHeight;
    let moved = false;
    let raf = 0;
    let nx = ol;
    let ny = ot;
    try { handle.setPointerCapture(e.pointerId); } catch { /* ignore */ }

    const move = (ev) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; rootEl.classList.add("is-dragging"); }
      const p = clampPos(ol + dx, ot + dy, w, hgt);
      nx = p.left;
      ny = p.top;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; rootEl.style.translate = `${nx}px ${ny}px`; });
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      rootEl.classList.remove("is-dragging");
      if (moved) {
        win.left = nx;
        win.top = ny;
        if (settings.snap) snapToCorner(w, hgt);
        saveWindow();
      } else if (clickToRestore) {
        setMinimized(false);
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  function startResize(e, edge, handle) {
    if (e.button !== 0 || win.minimized) return;
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX;
    const sy = e.clientY;
    const ow = win.width;
    const oh = win.height;
    rootEl.classList.add("is-resizing");
    try { handle.setPointerCapture(e.pointerId); } catch { /* ignore */ }

    const move = (ev) => {
      if (edge.includes("r")) win.width = clamp(Math.round(ow + ev.clientX - sx), MIN_W, Math.min(MAX_W, innerWidth - win.left - 8));
      if (edge.includes("b")) win.height = clamp(Math.round(oh + ev.clientY - sy), MIN_H, Math.min(MAX_H, innerHeight - win.top - 8));
      rootEl.style.width = `${win.width}px`;
      rootEl.style.height = `${win.height}px`;
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      rootEl.classList.remove("is-resizing");
      const match = SIZE_ORDER.find((k) => SIZES[k][0] === win.width && SIZES[k][1] === win.height);
      updateSettings({ size: match || "custom" });
      saveWindow();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }

  window.addEventListener("resize", () => {
    if (!rootEl || !win.open) return;
    cancelAnimationFrame(window.__ebResizeRaf);
    window.__ebResizeRaf = requestAnimationFrame(layout);
  });

  /* =====================================================================
   * Open / close / minimize
   * ===================================================================== */

  function setOpen(next, { silent = false } = {}) {
    clearTimeout(manualHideTimer);
    manualHideTimer = 0;
    createWindow();
    win.open = Boolean(next);
    if (next) {
      clearTimeout(discardAckTimer);
      discardAckTimer = 0;
      win.minimized = false;
      ensureIframe();
      renderTitlebar();
      postSession();
      postToEmbed({ type: "edgebook:window-opened" });
      if (iframeReady) pollTvState();
    } else {
      closeSheet();
      try {
        iframeEl?.blur?.();
        if (document.activeElement && rootEl?.contains(document.activeElement) && typeof document.activeElement.blur === "function") {
          document.activeElement.blur();
        }
        window.focus();
      } catch { /* ignore */ }
    }
    layout();
    if (!silent) saveWindow();
  }

  function toggleWindow() {
    const now = Date.now();
    if (now - lastToggleAt < 250) return; // de-dupe native command + page hotkey
    lastToggleAt = now;
    setOpen(!win.open);
  }

  function clearTradeTrackingState({ dismissCurrent = true } = {}) {
    if (dismissCurrent) {
      tvDismissedAt = Date.now();
      for (const sig of knownToastSigs) dismissedToastSigs.add(sig);
      for (const sig of collectVisibleToastSigs()) dismissedToastSigs.add(sig);
      if (toastState.lastToastSig) dismissedToastSigs.add(toastState.lastToastSig);
      if (toastState.lastCloseSig) dismissedToastSigs.add(toastState.lastCloseSig);
      try {
        const curDom = readTvPanelSnapshot();
        if (curDom.sourceKind === "position") {
          dismissedDomPosSigs.add(`dom:${curDom.instrument || ""}:${curDom.direction || ""}:${curDom.entryPrice ?? ""}`);
        }
      } catch { /* ignore */ }
      if (lastTvSnapshot?.instrument && (lastTvSnapshot.direction || lastTvSnapshot.entryPrice != null)) {
        dismissedDomPosSigs.add(`pill:${lastTvSnapshot.instrument}:${lastTvSnapshot.direction || ""}:${lastTvSnapshot.entryPrice ?? ""}`);
        dismissedDomPosSigs.add(`dom:${lastTvSnapshot.instrument}:${lastTvSnapshot.direction || ""}:${lastTvSnapshot.entryPrice ?? ""}`);
      }
      saveOverlayDismissState();
    }
    lastTvHash = "";
    lastTvSnapshot = null;
    bridgeSnapshot = null;
    toastState = {
      instrument: null,
      direction: null,
      entryPrice: null,
      exitPrice: null,
      stopLoss: null,
      takeProfit: null,
      quantity: null,
      entryTime: null,
      exitTime: null,
      exitOrderType: null,
      exitQty: null,
      isOpen: false,
      openedAt: 0,
      closedAt: 0,
      lastToastSig: toastState.lastToastSig || "",
      lastCloseSig: toastState.lastCloseSig || "",
    };
    peakTracker = {
      key: "",
      entryTime: null,
      exitTime: null,
      entryPrice: null,
      exitPrice: null,
      direction: null,
      quantity: null,
      pnl: null,
      maxProfit: null,
      maxProfitPrice: null,
      maxProfitAt: null,
      maxLoss: null,
      maxLossPrice: null,
      maxLossAt: null,
      stopHistory: [],
      lastStopLoss: null,
      pendingSl: null,
      lastTakeProfit: null,
      pendingTp: null,
      exitOrderType: null,
      exitQty: null,
      closedAt: 0,
      instrument: null,
      wasOpen: false,
      lastLivePrice: null,
    };
    overlayResetSeq++;
    activeJournalSessionId = "";
    window.postMessage({ source: "edgebook-quick-plan-content", type: "reset-tv-trade", dismissCurrent, resetToken: overlayResetSeq }, "*");
  }

  function discardAndClose() {
    if (isRecActive()) {
      discardRecording = true;
      finishAfterStop = false;
      stopRecording();
    }
    clearTradeTrackingState({ dismissCurrent: true });
    pendingCaptures = [];
    pendingVideos = [];
    attachedCount = 0;
    updateBadge();
    needsFreshEmbedBoot = true;
    clearTimeout(discardAckTimer);
    discardAckTimer = 0;
    setOpen(false);
    win.minimized = false;
    saveWindow.flush();
    if (iframeReady) {
      postToEmbed({ type: "edgebook:discard-and-reset" });
      discardAckTimer = setTimeout(() => {
        discardAckTimer = 0;
        if (!win.open && iframeEl) {
          iframeReady = false;
          setLoad("idle");
          iframeEl.removeAttribute("src");
        }
      }, 600);
    } else if (iframeEl) {
      iframeReady = false;
      setLoad("idle");
      iframeEl.removeAttribute("src");
    }
  }

  function setMinimized(next) {
    closeSheet();
    win.minimized = Boolean(next);
    renderTitlebar();
    layout();
    // pill width is only known after render
    if (win.minimized) requestAnimationFrame(layout);
    saveWindow();
  }

  function cycleSize() {
    const i = SIZE_ORDER.indexOf(settings.size);
    updateSettings({ size: SIZE_ORDER[(i + 1) % SIZE_ORDER.length] });
  }

  function hideTemporarilyForNativeCapture() {
    if (!rootEl) return;
    clearTimeout(manualHideTimer);
    win.open = false;
    layout();
    manualHideTimer = setTimeout(() => {
      manualHideTimer = 0;
      setOpen(true);
      try { iframeEl?.focus?.(); } catch { /* ignore */ }
      toast("Paste into the chart with ⌘V", "info");
    }, 6000);
  }

  /* =====================================================================
   * Status + toast
   * ===================================================================== */

  function status() {
    if (!navigator.onLine) return { id: "offline", label: "Offline" };
    if (token) return { id: "connected", label: "Connected" };
    return { id: "signed-out", label: "Not signed in" };
  }

  function updateStatus() {
    const s = status();
    if (statusEl) {
      statusEl.setAttribute("data-status", s.id);
      statusEl.setAttribute("title", s.label);
      statusEl.setAttribute("aria-label", s.label);
    }
    controls.statusText?.set(s);
  }

  function updateBadge() {
    if (!badgeEl) return;
    badgeEl.hidden = attachedCount === 0;
    badgeEl.textContent = attachedCount > 0 ? `${attachedCount}/2` : "";
  }

  function toast(message, kind = "ok") {
    if (!toastEl) return;
    toastEl.replaceChildren(h("span", { class: `eb-qp-toast-ico is-${kind}` }, icon(kind === "error" ? "alert" : "check")), h("span", { text: message }));
    toastEl.classList.add("is-visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl?.classList.remove("is-visible"), 2600);
  }

  /* =====================================================================
   * DOM: window
   * ===================================================================== */

  function logo() {
    return h("span", { class: "eb-qp-logo", "aria-hidden": "true", text: "E" });
  }

  function kbdLabel(name) {
    const c = commands[name];
    if (c?.shortcut) return c.shortcut;
    const key = name === "toggle-quick-plan" ? "P" : name === "capture-clean-chart" ? "E" : "R";
    return MAC ? `⌥⇧${key}` : `Alt+Shift+${key}`;
  }

  function iconButton(name, label, onClick, extra = "") {
    return h("button", { type: "button", class: `eb-qp-btn ${extra}`.trim(), title: label, "aria-label": label, onClick }, icon(name));
  }

  function recordingControl() {
    const active = isRecActive();
    if (!active) {
      return iconButton("record", `Record screen (${kbdLabel("toggle-screen-recording")})`, toggleRecording);
    }
    const ny = nyTimeParts();
    return h(
      "button",
      {
        type: "button",
        class: "eb-qp-rec-pill",
        title: `Stop & attach recording (${kbdLabel("toggle-screen-recording")}) · ${ny.hh}:${ny.mm}:${ny.ss} NY`,
        "aria-label": `Stop screen recording (${fmtRecTimer(recElapsedSec)} · ${ny.hh}:${ny.mm} NY)`,
        onClick: toggleRecording,
      },
      h("span", { class: "eb-qp-rec-dot", "aria-hidden": "true" }),
      h("span", { text: `${fmtRecTimer(recElapsedSec)} · ${ny.hh}:${ny.mm} NY` }),
    );
  }

  function renderTitlebar() {
    if (!titlebarEl) return;
    titlebarEl.replaceChildren();
    titlebarEl.classList.toggle("is-pill", Boolean(win.minimized));
    badgeEl = h("span", { class: "eb-qp-badge", hidden: true });
    statusEl = h("span", { class: "eb-qp-status", role: "img" });
    const isRec = isRecActive();

    if (win.minimized) {
      titlebarEl.append(
        h("div", { class: "eb-qp-pill" }, logo(), h("span", { class: "eb-qp-title", text: "Quick Plan" }), statusEl, badgeEl),
        isRec ? recordingControl() : null,
        iconButton("expand", "Expand Quick Plan", () => setMinimized(false), "eb-qp-pill-btn"),
      );
    } else {
      const minimal = settings.controls === "minimal";
      const light = (kind, label, glyph, fn) =>
        h("button", { type: "button", class: `eb-qp-light is-${kind}`, title: label, "aria-label": label, onClick: fn }, icon(glyph));

      const left = minimal
        ? h("div", { class: "eb-qp-side" })
        : h(
            "div",
            { class: "eb-qp-side eb-qp-lights", role: "group", "aria-label": "Window controls" },
            light("close", "Discard trade & close", "gClose", discardAndClose),
            light("min", "Minimize", "gMin", () => setMinimized(true)),
            light("zoom", "Change size", "gZoom", cycleSize),
          );

      const actions = h(
        "div",
        { class: "eb-qp-side eb-qp-actions" },
        recordingControl(),
        iconButton("camera", `Capture clean chart (${kbdLabel("capture-clean-chart")})`, () => void send({ type: "EDGEBOOK_CAPTURE_REQUEST" })),
        iconButton("eye", "Hide for 6 s to take a screenshot (⌘⇧4, then ⌘V)", hideTemporarilyForNativeCapture),
        iconButton("sliders", "Settings", () => (sheetEl?.classList.contains("is-open") ? closeSheet() : openSheet()), "eb-qp-settings-btn"),
        minimal ? iconButton("minus", "Minimize", () => setMinimized(true)) : null,
        minimal ? iconButton("close", "Discard trade & close", discardAndClose) : null,
      );

      titlebarEl.append(left, h("div", { class: "eb-qp-center" }, logo(), h("span", { class: "eb-qp-title", text: "Quick Plan" }), statusEl, badgeEl), actions);
    }
    updateStatus();
    updateBadge();
    if (sheetEl?.classList.contains("is-open")) titlebarEl.querySelector(".eb-qp-settings-btn")?.classList.add("is-active");
  }

  function createWindow() {
    if (rootEl) return;

    rootEl = h("section", { class: "eb-qp-root", "aria-label": "Edgebook Quick Plan" });
    titlebarEl = h("header", { class: "eb-qp-titlebar" });

    iframeEl = h("iframe", { class: "eb-qp-iframe", title: "Edgebook Plan Trade", allow: "clipboard-read; clipboard-write" });
    iframeEl.addEventListener("load", () => {
      if (!iframeEl.getAttribute("src") || iframeReady) return;
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => {
        if (!iframeReady && loadState === "loading") {
          setLoad("error");
          updateErrorCopy();
        }
      }, 6000);
    });
    iframeEl.addEventListener("error", () => {
      if (!iframeEl.getAttribute("src")) return;
      clearTimeout(loadTimer);
      iframeReady = false;
      setLoad("error");
      updateErrorCopy();
    });

    errorSubEl = h("p", { class: "eb-qp-error-sub" });
    const skeleton = h(
      "div",
      { class: "eb-qp-skeleton", "aria-hidden": "true" },
      h("div", { class: "eb-qp-skel-logo" }, logo()),
      h("div", { class: "eb-qp-skel-line is-w60" }),
      h("div", { class: "eb-qp-skel-line is-w85" }),
      h("div", { class: "eb-qp-skel-line is-w45" }),
    );
    const errorView = h(
      "div",
      { class: "eb-qp-error", role: "alert" },
      h("span", { class: "eb-qp-error-ico" }, icon("alert")),
      h("h3", { class: "eb-qp-error-title", text: "Can’t reach Edgebook" }),
      errorSubEl,
      h(
        "div",
        { class: "eb-qp-error-actions" },
        h("button", { type: "button", class: "eb-qp-pill-action is-primary", text: "Try again", onClick: loadIframe }),
        h("button", { type: "button", class: "eb-qp-pill-action", text: "Open Edgebook", onClick: () => void send({ type: "EDGEBOOK_OPEN_EDGEBOOK" }) }),
      ),
    );
    updateErrorCopy();

    const body = h("div", { class: "eb-qp-body" }, iframeEl, skeleton, errorView);

    sheetEl = h("div", { class: "eb-qp-sheet-wrap", "aria-hidden": "true" });
    toastEl = h("div", { class: "eb-qp-toast", role: "status", "aria-live": "polite" });

    const edge = (name) => {
      const el = h("div", { class: `eb-qp-edge is-${name}`, "aria-hidden": "true" });
      el.addEventListener("pointerdown", (e) => startResize(e, name, el));
      return el;
    };

    rootEl.append(titlebarEl, body, sheetEl, toastEl, edge("r"), edge("b"), edge("rb"));
    document.documentElement.append(rootEl);

    titlebarEl.addEventListener("pointerdown", (e) => startDrag(e, titlebarEl, { clickToRestore: win.minimized }));
    titlebarEl.addEventListener("dblclick", (e) => {
      if (!e.target.closest("button") && !win.minimized) setMinimized(true);
    });
    rootEl.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && sheetEl.classList.contains("is-open")) {
        e.stopPropagation();
        closeSheet();
      }
    });

    setLoad(loadState);
    renderTitlebar();
    applyAppearance();
    layout();
  }

  /* =====================================================================
   * DOM: settings sheet
   * ===================================================================== */

  function segmented(options, onPick, label) {
    const thumb = h("span", { class: "eb-qp-seg-thumb", "aria-hidden": "true" });
    const btns = options.map(([v, t]) => h("button", { type: "button", role: "radio", class: "eb-qp-seg-opt", text: t, onClick: () => onPick(v) }));
    const el = h("div", { class: "eb-qp-seg", role: "radiogroup", "aria-label": label }, thumb, btns);
    el.style.setProperty("--n", String(options.length));
    return {
      el,
      set(v) {
        const i = options.findIndex((o) => o[0] === v);
        el.style.setProperty("--i", String(Math.max(i, 0)));
        thumb.style.opacity = i < 0 ? "0" : "1";
        btns.forEach((b, j) => {
          b.setAttribute("aria-checked", String(j === i));
          b.tabIndex = j === i || (i < 0 && j === 0) ? 0 : -1;
        });
      },
    };
  }

  function switchControl(label, onChange) {
    const b = h("button", { type: "button", role: "switch", class: "eb-qp-switch", "aria-label": label, "aria-checked": "false" }, h("span", { class: "eb-qp-knob" }));
    b.addEventListener("click", () => onChange(b.getAttribute("aria-checked") !== "true"));
    return { el: b, set: (v) => b.setAttribute("aria-checked", String(Boolean(v))) };
  }

  function sliderControl({ min, max, label, format, onInput }) {
    const input = h("input", { type: "range", min, max, step: 1, class: "eb-qp-range", "aria-label": label });
    const out = h("span", { class: "eb-qp-val" });
    const paint = () => {
      input.style.setProperty("--p", `${((input.value - min) / (max - min)) * 100}%`);
      out.textContent = format(Number(input.value));
    };
    input.addEventListener("input", () => {
      paint();
      onInput(Number(input.value));
    });
    return { el: h("div", { class: "eb-qp-slider" }, input, out), set: (v) => { input.value = String(v); paint(); } };
  }

  function row(label, control, { sub, stack = false } = {}) {
    return h(
      "div",
      { class: `eb-qp-row${stack ? " is-stack" : ""}` },
      h("div", { class: "eb-qp-row-main" }, h("div", { class: "eb-qp-row-label", text: label }), sub ? h("div", { class: "eb-qp-row-sub", text: sub }) : null),
      control,
    );
  }

  function actionRow(label, iconName, onClick, extra = "") {
    return h("button", { type: "button", class: `eb-qp-row is-action ${extra}`.trim(), onClick }, h("span", { class: "eb-qp-row-label", text: label }), iconName ? icon(iconName) : null);
  }

  function group(title, rows, footer) {
    return h(
      "section",
      { class: "eb-qp-group" },
      title ? h("h3", { class: "eb-qp-group-title", text: title }) : null,
      h("div", { class: "eb-qp-list" }, rows),
      footer ? h("p", { class: "eb-qp-foot", text: footer }) : null,
    );
  }

  function keycaps(label) {
    const parts = label.includes("+") ? label.split("+") : Array.from(label);
    return h("span", { class: "eb-qp-keys" }, parts.map((p) => h("kbd", { class: "eb-qp-kbd", text: p })));
  }

  let swatchEls = [];
  let customSwatch = null;
  function paintSwatches() {
    const dark = rootEl?.getAttribute("data-eb-theme") === "dark";
    for (const s of swatchEls) {
      const id = s.getAttribute("data-id");
      s.style.setProperty("--c", ACCENTS[id][dark ? 1 : 0]);
      s.setAttribute("aria-checked", String(settings.accent === id));
    }
    if (customSwatch) {
      const isCustom = HEX.test(String(settings.accent));
      customSwatch.parentElement?.setAttribute("aria-checked", String(isCustom));
      customSwatch.value = isCustom ? settings.accent : resolveAccent(dark ? "dark" : "light").slice(0, 7);
    }
  }

  function accentPicker() {
    swatchEls = Object.keys(ACCENTS).map((id) =>
      h("button", { type: "button", role: "radio", class: "eb-qp-swatch", "data-id": id, title: id[0].toUpperCase() + id.slice(1), "aria-label": `${id} accent`, onClick: () => updateSettings({ accent: id }) }),
    );
    customSwatch = h("input", { type: "color", class: "eb-qp-color", "aria-label": "Custom accent colour" });
    customSwatch.addEventListener("input", () => updateSettings({ accent: customSwatch.value }));
    const custom = h("label", { class: "eb-qp-swatch is-custom", role: "radio", title: "Custom colour" }, customSwatch);
    return h("div", { class: "eb-qp-swatches", role: "radiogroup", "aria-label": "Accent colour" }, swatchEls, custom);
  }

  function buildSheet() {
    if (sheetBuilt || !sheetEl) return;
    sheetBuilt = true;
    const c = controls;

    c.theme = segmented([["auto", "Auto"], ["light", "Light"], ["dark", "Dark"]], (v) => updateSettings({ theme: v }), "Theme");
    c.opacity = sliderControl({ min: 60, max: 100, label: "Window opacity", format: (v) => `${v}%`, onInput: (v) => updateSettings({ opacity: v }) });
    c.radius = sliderControl({ min: 12, max: 30, label: "Corner radius", format: (v) => `${v} px`, onInput: (v) => updateSettings({ radius: v }) });
    c.fadeIdle = switchControl("Fade when idle", (v) => updateSettings({ fadeIdle: v }));
    c.size = segmented([["compact", "Compact"], ["standard", "Standard"], ["large", "Large"]], (v) => updateSettings({ size: v }), "Window size");
    c.controls = segmented([["mac", "macOS"], ["minimal", "Minimal"]], (v) => updateSettings({ controls: v }), "Window controls");
    c.snap = switchControl("Snap to corners", (v) => updateSettings({ snap: v }));
    c.preload = switchControl("Instant open", (v) => updateSettings({ preload: v }));
    c.rememberOpen = switchControl("Reopen where I left off", (v) => updateSettings({ rememberOpen: v }));
    c.autoOpen = switchControl("Open automatically on charts", (v) => updateSettings({ autoOpen: v }));
    c.reduceMotion = switchControl("Reduce motion", (v) => updateSettings({ reduceMotion: v }));

    const statusDot = h("span", { class: "eb-qp-status is-inline" });
    const statusLabel = h("span");
    c.statusText = { set: (s) => { statusDot.setAttribute("data-status", s.id); statusLabel.textContent = s.label; } };
    c.syncedText = h("span", { class: "eb-qp-muted" });

    const shortcutRows = ["toggle-quick-plan", "capture-clean-chart", "toggle-screen-recording"].map((name) =>
      row(
        name === "toggle-quick-plan"
          ? "Show or hide"
          : name === "capture-clean-chart"
            ? "Capture clean chart"
            : "Record screen",
        keycaps(kbdLabel(name)),
      ),
    );
    const shortcutHelp = IS_SAFARI
      ? "Change these in Safari → Settings → Extensions → Edgebook Quick Plan → Shortcuts."
      : "Change these at brave://extensions/shortcuts (chrome://extensions/shortcuts in Chrome).";

    const done = h("button", { type: "button", class: "eb-qp-done", text: "Done", onClick: closeSheet });
    const content = h(
      "div",
      { class: "eb-qp-sheet-scroll" },
      group("Appearance", [
        row("Theme", c.theme.el, { sub: "Auto follows your Edgebook theme" }),
        row("Accent", accentPicker(), { stack: true }),
        row("Window opacity", c.opacity.el, { stack: true }),
        row("Corner radius", c.radius.el, { stack: true }),
        row("Fade when idle", c.fadeIdle.el, { sub: "Dim the window while your pointer is elsewhere" }),
      ]),
      group("Window", [
        row("Size", c.size.el),
        row("Controls", c.controls.el),
        row("Snap to corners", c.snap.el),
        row("Instant open", c.preload.el, { sub: "Keeps Plan Trade loaded in the background" }),
        row("Reopen where I left off", c.rememberOpen.el),
        row("Open automatically on charts", c.autoOpen.el),
        row("Reduce motion", c.reduceMotion.el),
      ]),
      group(
        "Shortcuts",
        [...shortcutRows, IS_SAFARI ? null : actionRow("Change shortcuts…", "external", () => void send({ type: "EDGEBOOK_OPEN_SHORTCUTS" }))],
        shortcutHelp,
      ),
      group("Sync", [
        row("Edgebook", h("span", { class: "eb-qp-status-text" }, statusDot, statusLabel)),
        row("Last synced", c.syncedText),
        actionRow("Sync now", "refresh", syncNow),
        actionRow("Open Edgebook", "external", () => void send({ type: "EDGEBOOK_OPEN_EDGEBOOK" })),
      ]),
      group(null, [actionRow("Reset all settings", null, resetSettings, "is-destructive")], `Quick Plan ${api.runtime.getManifest?.().version || ""}`.trim()),
    );

    const sheet = h(
      "div",
      { class: "eb-qp-sheet", role: "dialog", "aria-modal": "true", "aria-label": "Quick Plan settings" },
      h("div", { class: "eb-qp-grabber", "aria-hidden": "true" }),
      h("div", { class: "eb-qp-sheet-h" }, h("span", { class: "eb-qp-sheet-side" }), h("h2", { class: "eb-qp-sheet-title", text: "Settings" }), h("span", { class: "eb-qp-sheet-side is-end" }, done)),
      content,
    );
    sheetEl.append(h("div", { class: "eb-qp-scrim", onClick: closeSheet }), sheet);
    controls.done = done;
    syncSheet();
    updateStatus();
  }

  function syncSheet() {
    if (!sheetBuilt) return;
    const c = controls;
    c.theme.set(settings.theme);
    c.opacity.set(settings.opacity);
    c.radius.set(settings.radius);
    c.fadeIdle.set(settings.fadeIdle);
    c.size.set(settings.size);
    c.controls.set(settings.controls);
    c.snap.set(settings.snap);
    c.preload.set(settings.preload);
    c.rememberOpen.set(settings.rememberOpen);
    c.autoOpen.set(settings.autoOpen);
    c.reduceMotion.set(settings.reduceMotion);
    c.syncedText.textContent = ago(syncedAt);
    paintSwatches();
  }

  function openSheet() {
    createWindow();
    buildSheet();
    sheetEl.classList.add("is-open");
    sheetEl.setAttribute("aria-hidden", "false");
    titlebarEl.querySelector(".eb-qp-settings-btn")?.classList.add("is-active");
    syncSheet();
    clearInterval(agoTimer);
    agoTimer = setInterval(() => controls.syncedText && (controls.syncedText.textContent = ago(syncedAt)), 15000);
    void refreshCommands();
    setTimeout(() => controls.done?.focus({ preventScroll: true }), 60);
  }

  function closeSheet() {
    if (!sheetEl) return;
    sheetEl.classList.remove("is-open");
    sheetEl.setAttribute("aria-hidden", "true");
    titlebarEl?.querySelector(".eb-qp-settings-btn")?.classList.remove("is-active");
    clearInterval(agoTimer);
  }

  async function refreshCommands() {
    const b = await send({ type: "EDGEBOOK_GET_BOOTSTRAP" });
    if (b?.commands) commands = b.commands;
    if (b?.syncedAt) syncedAt = b.syncedAt;
    if (sheetBuilt && sheetEl.classList.contains("is-open")) {
      // Re-render shortcut keycaps with the real, user-assigned shortcuts.
      const rows = sheetEl.querySelectorAll(".eb-qp-keys");
      ["toggle-quick-plan", "capture-clean-chart", "toggle-screen-recording"].forEach((name, i) => rows[i]?.replaceWith(keycaps(kbdLabel(name))));
      syncSheet();
    }
    renderTitlebar();
  }

  async function syncNow() {
    toast("Syncing…", "info");
    const r = await send({ type: "EDGEBOOK_SYNC_NOW" });
    if (r?.loggedIn) toast("Synced with Edgebook");
    else toast("Sign in to Edgebook to sync", "error");
  }

  function resetSettings() {
    updateSettings({ ...DEFAULT_SETTINGS });
    win.width = SIZES.standard[0];
    win.height = SIZES.standard[1];
    win.left = null;
    win.top = DEFAULT_WINDOW.top;
    animateSize();
    layout();
    saveWindow();
    saveSettings.flush();
    toast("Settings reset");
  }

  /* =====================================================================
   * Settings updates
   * ===================================================================== */

  function updateSettings(patch, { persist = true } = {}) {
    const prev = settings;
    settings = normalizeSettings({ ...settings, ...patch });
    const preset = SIZES[settings.size];
    const sizeChanged = settings.size !== prev.size && preset;
    if (sizeChanged) {
      [win.width, win.height] = preset;
      animateSize();
    }
    applyAppearance();
    if (prev.controls !== settings.controls) renderTitlebar();
    if (sizeChanged) {
      layout();
      saveWindow();
    }
    if (prev.theme !== settings.theme) postTheme();
    postAppearance();
    syncSheet();
    if (persist) saveSettings();
  }

  /* =====================================================================
   * Storage + runtime + iframe messages
   * ===================================================================== */

  function handlePing(v) {
    if (!v || v.origin !== "site" || !v.id || v.id === lastPingId) return;
    lastPingId = v.id;
    postToEmbed({ type: "edgebook:refresh-journal" });
  }

  function applyToken(next) {
    const t = next ?? null;
    if (t === token) return;
    token = t;
    postSession();
    updateStatus();
  }
  function applySiteTheme(next) {
    const t = next || "system";
    if (t === siteTheme) return;
    siteTheme = t;
    applyAppearance();
    postTheme();
  }
  function applyExternalSettings(raw) {
    const next = normalizeSettings(raw);
    if (JSON.stringify(next) === JSON.stringify(settings)) return;
    const prev = settings;
    settings = next;
    applyAppearance();
    if (prev.controls !== next.controls) renderTitlebar();
    if (prev.theme !== next.theme) postTheme();
    postAppearance();
    syncSheet();
  }

  api.storage?.onChanged?.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[KEYS.settings]) applyExternalSettings(changes[KEYS.settings].newValue);
    if (changes[KEYS.theme]) applySiteTheme(changes[KEYS.theme].newValue);
    if (changes[KEYS.token]) applyToken(changes[KEYS.token].newValue);
    if (changes[KEYS.syncedAt]) {
      syncedAt = changes[KEYS.syncedAt].newValue || 0;
      if (controls.syncedText) controls.syncedText.textContent = ago(syncedAt);
    }
    if (changes[KEYS.ping]) handlePing(changes[KEYS.ping].newValue);
  });

  const lastActionAt = { toggle: 0, record: 0 };
  function shouldRunAction(kind, windowMs = 250) {
    const now = Date.now();
    if (now - lastActionAt[kind] < windowMs) return false;
    lastActionAt[kind] = now;
    return true;
  }

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    switch (msg.type) {
      case "EDGEBOOK_PING":
        sendResponse({ ok: true });
        return false;

      case "EDGEBOOK_TOGGLE":
        if (shouldRunAction("toggle")) toggleWindow();
        sendResponse({ ok: true, open: win.open });
        return false;

      case "EDGEBOOK_TOGGLE_RECORDING":
        if (shouldRunAction("record")) toggleRecording();
        sendResponse({ ok: true });
        return false;

      case "EDGEBOOK_HIDE_FOR_CAPTURE": {
        const wasVisible = Boolean(rootEl && win.open && rootEl.classList.contains("is-open"));
        rootEl?.classList.add("is-capturing");
        requestAnimationFrame(() => requestAnimationFrame(() => sendResponse({ wasVisible })));
        return true;
      }

      case "EDGEBOOK_RESTORE_WITH_CAPTURE": {
        createWindow();
        rootEl.classList.remove("is-capturing");
        win.open = true;
        win.minimized = false;
        ensureIframe();
        renderTitlebar();
        layout();
        saveWindow();
        if (msg.dataUrl) {
          const ny = nyTimeParts();
          pendingCaptures.push({ dataUrl: msg.dataUrl, fileName: `TradingView ${ny.hh}.${ny.mm}.${ny.ss} NY.png` });
          flushCaptures();
          toast("Clean chart attached");
        }
        sendResponse({ ok: true });
        return false;
      }

      case "EDGEBOOK_RESTORE_AFTER_ERROR":
        rootEl?.classList.remove("is-capturing");
        setOpen(msg.wasVisible !== false);
        toast(msg.message || "Couldn’t capture the chart", "error");
        sendResponse({ ok: true });
        return false;

      case "EDGEBOOK_THEME_UPDATE":
        applySiteTheme(msg.theme);
        break;
      case "EDGEBOOK_SESSION_UPDATE":
        applyToken(msg.token);
        break;
      case "EDGEBOOK_SETTINGS_UPDATE":
        if (msg.settings) applyExternalSettings(msg.settings);
        break;
      case "EDGEBOOK_REFRESH_JOURNAL":
        if (msg.source === "site") handlePing({ origin: "site", id: msg.id || `m${Date.now()}` });
        break;
      case "EDGEBOOK_TAB_REC_STATE":
        tabRecActive = Boolean(msg.active);
        recElapsedSec = Number(msg.elapsedSec) || 0;
        emitRecorderState();
        break;
      case "EDGEBOOK_TAB_REC_CHUNK":
        if (Number.isInteger(msg.index) && typeof msg.data === "string") {
          tabRecB64Parts[msg.index] = msg.data;
        }
        break;
      case "EDGEBOOK_TAB_REC_DONE": {
        tabRecActive = false;
        recElapsedSec = 0;
        stopMicRelay();
        emitRecorderState();
        const b64 = tabRecB64Parts.join("");
        tabRecB64Parts = [];
        if (discardRecording) {
          discardRecording = false;
          finishAfterStop = false;
          break;
        }
        if (!msg.empty && b64) {
          const finalMime = msg.mimeType || "video/webm";
          const blob = base64ToBlob(b64, finalMime);
          if (blob.size > 0) {
            const ny = nyTimeParts(recStartAt || Date.now());
            const ext = finalMime.includes("mp4") ? "mp4" : "webm";
            const fileName = `TradingView ${ny.hh}.${ny.mm}.${ny.ss} NY.${ext}`;
            pendingVideos.push({ blob, fileName, mimeType: finalMime, durationSec: msg.durationSec || 1, recordedAt: msg.recordedAt || Date.now() });
            if (!finishAfterStop) {
              createWindow();
              ensureIframe();
              setOpen(true);
            }
            flushCaptures();
            if (!finishAfterStop) toast("Recording attached to trade");
          }
        }
        finishAfterStop = false;
        break;
      }
      default:
        break;
    }
    return false;
  });

  window.addEventListener("message", (event) => {
    if (event.origin !== ORIGIN) return;
    const data = event.data;
    if (!data || data.source !== "edgebook-quick-plan-embed") return;

    switch (data.type) {
      case "edgebook:bridge-ready":
        clearTimeout(loadTimer);
        iframeReady = true;
        setLoad("ready");
        postInit();
        if (needsFreshEmbedBoot) {
          needsFreshEmbedBoot = false;
          postToEmbed({ type: "edgebook:discard-and-reset" });
        }
        flushCaptures();
        break;
      case "edgebook:discard-done":
        clearTimeout(discardAckTimer);
        discardAckTimer = 0;
        needsFreshEmbedBoot = false;
        break;
      case "edgebook:close":
        setOpen(false);
        break;
      case "edgebook:request-session":
        postSession();
        void send({ type: "EDGEBOOK_SYNC_NOW" });
        break;
      case "edgebook:capture-request":
        void send({ type: "EDGEBOOK_CAPTURE_REQUEST" });
        break;
      case "edgebook:toggle-recording":
        toggleRecording();
        break;
      case "edgebook:stop-recording-for-finish":
        if (isRecActive()) {
          finishAfterStop = true;
          stopRecording();
        }
        break;
      case "edgebook:trade-saved":
        clearTradeTrackingState({ dismissCurrent: true });
        break;
      case "edgebook:finish-and-collapse":
        clearTradeTrackingState({ dismissCurrent: true });
        pendingCaptures = [];
        pendingVideos = [];
        attachedCount = 0;
        updateBadge();
        setOpen(false);
        toast("Trade & recording saved to Drive");
        break;
      case "edgebook:request-tv-state":
        if (typeof data.sessionId === "string" && data.sessionId) {
          activeJournalSessionId = data.sessionId;
        }
        if (data.force) {
          // Force refresh requests fresh position detection without clearing protections against dismissed positions
          lastTvHash = "";
        }
        pollTvState({ force: Boolean(data.force) });
        if (lastTvSnapshot && iframeReady && win.open && lastTvHash) {
          postToEmbed({
            type: "edgebook:tv-trade-state",
            snapshot: lastTvSnapshot,
            sessionId: activeJournalSessionId || undefined,
          });
        }
        break;
      case "edgebook:hotkey":
        if (data.action === "toggle-quick-plan") {
          if (shouldRunAction("toggle")) toggleWindow();
        } else if (data.action === "capture-clean-chart") {
          void send({ type: "EDGEBOOK_PAGE_HOTKEY", action: data.action });
        } else if (data.action === "toggle-screen-recording") {
          setTimeout(() => {
            if (shouldRunAction("record")) toggleRecording();
          }, 40);
        }
        break;
      case "edgebook:journal-synced": {
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        lastPingId = id;
        void storageSet({ [KEYS.ping]: { id, origin: "quick-plan", t: Date.now() } });
        void send({ type: "EDGEBOOK_JOURNAL_CHANGED", origin: "quick-plan", id });
        break;
      }
      case "edgebook:state":
        attachedCount = Number(data.attachedCount) || 0;
        updateBadge();
        break;
      default:
        break;
    }
  });

  /* =====================================================================
   * Page hotkeys (fallback when the browser doesn't deliver commands, e.g. focus in the chart)
   * ===================================================================== */

  function isEditable(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el.isContentEditable) return true;
    return ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName) || el.getAttribute("role") === "textbox";
  }

  window.addEventListener(
    "keydown",
    (e) => {
      if (e.repeat || !e.altKey || !e.shiftKey || e.metaKey || e.ctrlKey || isEditable(e.target)) return;
      if (e.code === "KeyP") {
        e.preventDefault();
        if (shouldRunAction("toggle")) toggleWindow();
      } else if (e.code === "KeyE") {
        e.preventDefault();
        void send({ type: "EDGEBOOK_PAGE_HOTKEY", action: "capture-clean-chart" });
      } else if (e.code === "KeyR") {
        e.preventDefault();
        // Yield briefly so browser commands.onCommand (which grants activeTab for tabCapture) runs first if bound
        setTimeout(() => {
          if (shouldRunAction("record")) toggleRecording();
        }, 40);
      }
    },
    true,
  );

  /* =====================================================================
   * Clipboard image paste (⌘V while focus is on Quick Plan chrome or TradingView)
   * ===================================================================== */

  let lastPasteSig = "";
  let lastPasteAt = 0;

  function clipboardImagesFrom(data) {
    if (!data) return [];
    const out = [];
    for (const item of Array.from(data.items || [])) {
      if (item.kind === "file" && typeof item.type === "string" && item.type.startsWith("image/")) {
        const f = item.getAsFile?.();
        if (f) out.push(f);
      }
    }
    if (out.length === 0) {
      for (const f of Array.from(data.files || [])) {
        if (typeof f.type === "string" && f.type.startsWith("image/")) out.push(f);
      }
    }
    return out;
  }

  window.addEventListener("paste", (e) => {
    if (!win.open || win.minimized || sheetEl?.classList.contains("is-open")) return;
    if (isEditable(e.target)) return;
    const files = clipboardImagesFrom(e.clipboardData);
    if (files.length === 0) return;

    const now = Date.now();
    const sig = files.map((f) => `${f.size}:${f.type}:${f.lastModified || 0}`).join("|");
    if (sig && sig === lastPasteSig && now - lastPasteAt < 800) {
      e.preventDefault();
      return;
    }
    lastPasteSig = sig;
    lastPasteAt = now;
    e.preventDefault();

    createWindow();
    ensureIframe();
    const ny = nyTimeParts(now);
    for (let i = 0; i < Math.min(files.length, 2); i++) {
      const file = files[i];
      const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
      const fileName = `Pasted screenshot ${ny.hh}.${ny.mm} NY${i ? `-${i + 1}` : ""}.${ext}`;
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === "string" ? reader.result : "";
        if (!dataUrl) return;
        pendingCaptures.push({ dataUrl, fileName });
        flushCaptures();
        toast("Chart pasted");
      };
      reader.readAsDataURL(file);
    }
  });

  window.addEventListener("pagehide", () => {
    saveWindow.flush();
    saveSettings.flush();
  });

  /* =====================================================================
   * Init — storage only, no network, no service-worker wake-up
   * ===================================================================== */

  (async function init() {
    const stored = await storageGet(Object.values(KEYS));
    settings = normalizeSettings(stored[KEYS.settings]);
    siteTheme = stored[KEYS.theme] || "system";
    token = stored[KEYS.token] ?? null;
    syncedAt = stored[KEYS.syncedAt] || 0;

    const saved = stored[KEYS.windowState] || {};
    const preset = SIZES[settings.size];
    win = {
      ...DEFAULT_WINDOW,
      ...saved,
      width: clamp(Number(saved.width) || (preset ? preset[0] : DEFAULT_WINDOW.width), MIN_W, MAX_W),
      height: clamp(Number(saved.height) || (preset ? preset[1] : DEFAULT_WINDOW.height), MIN_H, MAX_H),
    };

    const onChart = /^\/chart/.test(location.pathname);
    const wantOpen = settings.autoOpen && onChart ? true : settings.rememberOpen ? Boolean(saved.open) : false;
    win.open = wantOpen;
    if (!wantOpen) win.minimized = false;

    if (wantOpen) {
      createWindow();
      ensureIframe();
      layout();
    } else if (settings.preload) {
      idle(() => {
        if (rootEl) return;
        createWindow();
        ensureIframe();
        layout();
      });
    }
  })();
})();
