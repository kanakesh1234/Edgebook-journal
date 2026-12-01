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
    snap: true,
    preload: true, // instant open
    rememberOpen: true,
    autoOpen: false, // open automatically on /chart pages
    reduceMotion: false,
  };

  const DEFAULT_WINDOW = { open: false, minimized: false, width: 380, height: 560, left: null, top: 76 };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICONS = {
    camera: { els: [["path", { d: "M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.3-1.8a1.5 1.5 0 0 1 1.2-.6h2a1.5 1.5 0 0 1 1.2.6L15.5 6h2A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z" }], ["circle", { cx: 12, cy: 12.5, r: 3.2 }]] },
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
      snap: bool(s.snap, true),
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
  let attachedCount = 0;
  let lastToggleAt = 0;
  let lastPingId = "";
  let lastPostedTheme = "";
  let lastPostedAccent = "";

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
    if (!iframeReady || !pendingCaptures.length) return;
    for (const item of pendingCaptures.splice(0)) {
      postToEmbed({ type: "edgebook:captured-screenshot", dataUrl: item.dataUrl, fileName: item.fileName });
    }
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
    if (best && bd < 140) {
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
      win.minimized = false;
      ensureIframe();
      renderTitlebar();
      postSession();
      postToEmbed({ type: "edgebook:window-opened" });
    } else {
      closeSheet();
    }
    layout();
    if (!silent) saveWindow();
  }

  function toggleWindow() {
    const now = Date.now();
    if (now - lastToggleAt < 350) return; // de-dupe native command + page hotkey
    lastToggleAt = now;
    setOpen(!win.open);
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
    const key = name === "toggle-quick-plan" ? "P" : "E";
    return MAC ? `⌥⇧${key}` : `Alt+Shift+${key}`;
  }

  function iconButton(name, label, onClick, extra = "") {
    return h("button", { type: "button", class: `eb-qp-btn ${extra}`.trim(), title: label, "aria-label": label, onClick }, icon(name));
  }

  function renderTitlebar() {
    if (!titlebarEl) return;
    titlebarEl.replaceChildren();
    titlebarEl.classList.toggle("is-pill", Boolean(win.minimized));
    badgeEl = h("span", { class: "eb-qp-badge", hidden: true });
    statusEl = h("span", { class: "eb-qp-status", role: "img" });

    if (win.minimized) {
      titlebarEl.append(
        h("div", { class: "eb-qp-pill" }, logo(), h("span", { class: "eb-qp-title", text: "Quick Plan" }), statusEl, badgeEl),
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
            light("close", `Hide (${kbdLabel("toggle-quick-plan")})`, "gClose", () => setOpen(false)),
            light("min", "Minimize", "gMin", () => setMinimized(true)),
            light("zoom", "Change size", "gZoom", cycleSize),
          );

      const actions = h(
        "div",
        { class: "eb-qp-side eb-qp-actions" },
        iconButton("camera", `Capture clean chart (${kbdLabel("capture-clean-chart")})`, () => void send({ type: "EDGEBOOK_CAPTURE_REQUEST" })),
        iconButton("eye", "Hide for 6 s to take a screenshot (⌘⇧4, then ⌘V)", hideTemporarilyForNativeCapture),
        iconButton("sliders", "Settings", () => (sheetEl?.classList.contains("is-open") ? closeSheet() : openSheet()), "eb-qp-settings-btn"),
        minimal ? iconButton("minus", "Minimize", () => setMinimized(true)) : null,
        minimal ? iconButton("close", `Hide (${kbdLabel("toggle-quick-plan")})`, () => setOpen(false)) : null,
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
      if (!iframeEl.getAttribute("src")) return;
      clearTimeout(loadTimer);
      setLoad("ready");
      setTimeout(() => {
        iframeReady = true;
        postInit();
        flushCaptures();
      }, 120);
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

    const shortcutRows = ["toggle-quick-plan", "capture-clean-chart"].map((name) =>
      row(name === "toggle-quick-plan" ? "Show or hide" : "Capture clean chart", keycaps(kbdLabel(name))),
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
      ["toggle-quick-plan", "capture-clean-chart"].forEach((name, i) => rows[i]?.replaceWith(keycaps(kbdLabel(name))));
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

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    switch (msg.type) {
      case "EDGEBOOK_PING":
        sendResponse({ ok: true });
        return false;

      case "EDGEBOOK_TOGGLE":
        toggleWindow();
        sendResponse({ ok: true, open: win.open });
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
          const d = new Date();
          const pad = (n) => String(n).padStart(2, "0");
          pendingCaptures.push({ dataUrl: msg.dataUrl, fileName: `TradingView ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.png` });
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
        flushCaptures();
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
      case "edgebook:hotkey":
        if (data.action === "toggle-quick-plan") toggleWindow();
        else if (data.action === "capture-clean-chart") void send({ type: "EDGEBOOK_PAGE_HOTKEY", action: data.action });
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
        toggleWindow();
      } else if (e.code === "KeyE") {
        e.preventDefault();
        void send({ type: "EDGEBOOK_PAGE_HOTKEY", action: "capture-clean-chart" });
      }
    },
    true,
  );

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
