/* Edgebook Extension Dashboard Controller
 * Matches Edgebook Journal Web App aesthetic while preserving 100% of MV3 port,
 * live ticks, sync, replay, bottom sheet, Cmd+K, CSV/JSON export, and undo delete logic.
 */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  const hasRuntime = Boolean(api && api.runtime && typeof api.runtime.sendMessage === "function");

  let appState = {
    trades: [],
    openTrades: [],
    pendingSyncCount: 0,
    hasAuthToken: false,
    authExpired: false,
    debugEnabled: false,
    debugEntries: [],
    eventTrace: [],
    rawFramesCount: 0,
    connectionDoctor: null,
  };

  let activeTab = "live";
  let activeInsightsSub = "performance";
  let openSheetTradeId = null;
  let replayTimer = null;
  let lastDeletedTrade = null;
  let undoTimer = null;
  const rollerPrevVals = new Map();

  const filters = {
    quick: "all", // all | win | loss | starred
    platform: "all",
    symbol: "all",
    date: "all",
    tag: "all",
    search: "",
    sort: "newest",
  };

  const $ = (id) => document.getElementById(id);

  // ─── FORMATTING HELPERS ────────────────────────────────────────────────────

  function esc(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtMoney(v, signed) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    const sign = v < 0 ? "-" : signed && v > 0 ? "+" : "";
    return `${sign}$${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function fmtCompactMoney(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "";
    const abs = Math.abs(v);
    const sign = v < 0 ? "-" : v > 0 ? "+" : "";
    if (abs >= 1000) return `${sign}$${(abs / 1000).toFixed(1)}k`;
    return `${sign}$${Math.round(abs)}`;
  }

  function fmtPrice(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtPts(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    const sign = v > 0 ? "+" : "";
    return `${sign}${v.toFixed(2)} pts`;
  }

  function fmtR(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return "—";
    const sign = v > 0 ? "+" : "";
    return `${sign}${v.toFixed(2)}R`;
  }

  function fmtDuration(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const s = Math.floor(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const remS = s % 60;
    if (m < 60) return remS > 0 ? `${m}m ${remS}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const remM = m % 60;
    return `${h}h ${remM}m`;
  }

  const NY_TIMEZONE = "America/New_York";
  const nyPartsFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const nyShortDateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TIMEZONE,
    month: "short",
    day: "numeric",
  });
  const nyFullDateFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TIMEZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const nyMonthFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TIMEZONE,
    month: "long",
    year: "numeric",
  });

  function getNyParts(tsMs) {
    const d = new Date(tsMs);
    const parts = {};
    for (const p of nyPartsFmt.formatToParts(d)) {
      if (p.type !== "literal") parts[p.type] = p.value;
    }
    const hh = parts.hour === "24" ? "00" : String(parts.hour || "00").padStart(2, "0");
    return {
      year: parts.year || String(d.getUTCFullYear()),
      month: String(parts.month || "01").padStart(2, "0"),
      day: String(parts.day || "01").padStart(2, "0"),
      hour: hh,
      minute: String(parts.minute || "00").padStart(2, "0"),
      second: String(parts.second || "00").padStart(2, "0"),
      ms: String(d.getMilliseconds()).padStart(3, "0"),
    };
  }

  function nyDateKey(tsMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs)) return "";
    const p = getNyParts(tsMs);
    return `${p.year}-${p.month}-${p.day}`;
  }

  function fmtTimeShort(tsMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs)) return "—";
    const p = getNyParts(tsMs);
    return `${p.hour}:${p.minute}`;
  }

  function fmtTimeSec(tsMs, withMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs)) return "—";
    const p = getNyParts(tsMs);
    if (withMs) return `${p.hour}:${p.minute}:${p.second}.${p.ms} NY`;
    return `${p.hour}:${p.minute}:${p.second} NY`;
  }

  function fmtDateTime(tsMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs)) return "—";
    return `${nyShortDateFmt.format(new Date(tsMs))} · ${fmtTimeSec(tsMs, false)}`;
  }

  function fmtDayHeading(dateKey) {
    const today = nyDateKey(Date.now());
    if (dateKey === today) return "Today";
    const yest = nyDateKey(Date.now() - 86400000);
    if (dateKey === yest) return "Yesterday";
    const parts = String(dateKey || "").split("-").map(Number);
    if (parts.length === 3 && parts.every(Number.isFinite)) {
      const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
      return nyFullDateFmt.format(dt);
    }
    return dateKey || "Session";
  }

  function deriveTrade(t) {
    if (window.EdgeBookTradeAnalytics && typeof window.EdgeBookTradeAnalytics.analyzeTrade === "function") {
      return window.EdgeBookTradeAnalytics.analyzeTrade(t);
    }
    return null;
  }

  function humanBand(band, widened) {
    if (widened) return "Widened";
    if (band === "INITIAL") return "Initial stop";
    if (band === "CANCELLED") return "Stop removed";
    if (band === "AT_BREAK_EVEN") return "Breakeven";
    if (band === "IN_PROFIT") return "Locked profit";
    if (band === "BEYOND_ENTRY") return "Tightened";
    return band || "SL moved";
  }

  // ─── FLICKER-FREE TABULAR DIGIT ROLLER ─────────────────────────────────────

  function buildRollerMarkup(str) {
    let html = "";
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch >= "0" && ch <= "9") {
        const d = Number(ch);
        let strip = "";
        for (let n = 0; n <= 9; n++) strip += `<span>${n}</span>`;
        html += `<span class="digit-col" data-idx="${i}"><span class="digit-strip" data-digit="${d}" style="transform:translateY(-${d}em)">${strip}</span></span>`;
      } else {
        html += `<span class="digit-col punct" data-idx="${i}">${esc(ch)}</span>`;
      }
    }
    return html;
  }

  function updateDigitRoller(el, key, numericVal) {
    if (!el) return;
    const formatted = fmtMoney(numericVal, true);
    const prev = rollerPrevVals.get(key);
    el.classList.toggle("pos", numericVal > 0.005);
    el.classList.toggle("neg", numericVal < -0.005);

    const largeJump = prev && Math.abs(numericVal - prev.val) > 250;
    const structureChanged = !prev || prev.str.length !== formatted.length || (prev.val < 0) !== (numericVal < 0);

    if (!el.dataset.rollerInit || structureChanged || largeJump) {
      el.innerHTML = buildRollerMarkup(formatted);
      el.dataset.rollerInit = "1";
    } else {
      const cols = el.querySelectorAll(".digit-col");
      for (let i = 0; i < formatted.length; i++) {
        const ch = formatted[i];
        const col = cols[i];
        if (!col) continue;
        if (ch >= "0" && ch <= "9") {
          const strip = col.querySelector(".digit-strip");
          if (strip && strip.dataset.digit !== ch) {
            strip.dataset.digit = ch;
            strip.style.transform = `translateY(-${Number(ch)}em)`;
          }
        } else if (col.textContent !== ch) {
          col.textContent = ch;
        }
      }
    }
    rollerPrevVals.set(key, { val: numericVal, str: formatted });
  }

  // ─── THEME, POPOVERS & NAVIGATION ──────────────────────────────────────────

  function applyTheme(theme) {
    const next = theme === "light" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
      localStorage.setItem("eb_dash_theme", next);
    } catch {
      /* ignore */
    }
  }

  function initTheme() {
    const params = new URLSearchParams(location.search);
    const qTheme = params.get("theme");
    if (qTheme === "light" || qTheme === "dark") {
      applyTheme(qTheme);
      return;
    }
    try {
      const saved = localStorage.getItem("eb_dash_theme");
      if (saved === "light" || saved === "dark") {
        applyTheme(saved);
        return;
      }
    } catch {
      /* ignore */
    }
    const prefersLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
    applyTheme(prefersLight ? "light" : "dark");
  }

  function closeAllPopovers() {
    ["gearMenu", "filterPopover", "moreMenu"].forEach((id) => {
      const el = $(id);
      if (el) el.classList.add("hidden");
    });
    ["gearMenuBtn", "filterToggleBtn", "moreMenuBtn"].forEach((id) => {
      const btn = $(id);
      if (btn) btn.setAttribute("aria-expanded", "false");
    });
  }

  function togglePopover(menuId, btnId) {
    const menu = $(menuId);
    const btn = $(btnId);
    if (!menu || !btn) return;
    const wasHidden = menu.classList.contains("hidden");
    closeAllPopovers();
    if (wasHidden) {
      menu.classList.remove("hidden");
      btn.setAttribute("aria-expanded", "true");
    }
  }

  function positionSegmentedThumb() {
    const nav = $("segmentedNav");
    const thumb = $("segmentedThumb");
    const activeBtn = nav && nav.querySelector(".rail-tab.active");
    if (!nav || !thumb || !activeBtn) return;
    thumb.style.width = `${activeBtn.offsetWidth}px`;
    thumb.style.transform = `translateX(${activeBtn.offsetLeft - 4}px)`;
  }

  function syncSubRailVisibility() {
    const wrap = $("subRailWrap");
    const jRail = $("journalSubRail");
    const iRail = $("insightsSubRail");
    if (!wrap || !jRail || !iRail) return;
    if (activeTab === "journal") {
      wrap.classList.remove("hidden");
      jRail.classList.remove("hidden");
      iRail.classList.add("hidden");
    } else if (activeTab === "insights") {
      wrap.classList.remove("hidden");
      jRail.classList.add("hidden");
      iRail.classList.remove("hidden");
    } else {
      wrap.classList.add("hidden");
      jRail.classList.add("hidden");
      iRail.classList.add("hidden");
    }
  }

  function switchTab(tab) {
    if (!["live", "journal", "insights"].includes(tab)) return;
    activeTab = tab;
    closeAllPopovers();
    document.querySelectorAll(".rail-tab").forEach((b) => {
      const isAct = b.dataset.tab === tab;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-selected", isAct ? "true" : "false");
    });
    ["live", "journal", "insights"].forEach((t) => {
      const panel = $(`panel-${t}`);
      if (panel) panel.classList.toggle("hidden", t !== tab);
    });
    syncSubRailVisibility();
    requestAnimationFrame(positionSegmentedThumb);
    if (tab === "insights") renderInsights();
    if (tab === "journal") renderJournal();
    if (tab === "live") renderLive();
  }

  function switchInsightsSub(sub) {
    if (!["performance", "behaviour", "time"].includes(sub)) return;
    activeInsightsSub = sub;
    document.querySelectorAll("#insightsSubRail .sub-pill").forEach((b) => {
      const isAct = b.dataset.isub === sub;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-selected", isAct ? "true" : "false");
    });
    ["performance", "behaviour", "time"].forEach((v) => {
      const el = $(`insView-${v}`);
      if (el) el.classList.toggle("hidden", v !== sub);
    });
    renderInsights();
  }

  // ─── TOP RAIL STATUS CHIP, SYNC & DIAGNOSTICS COUNTS ───────────────────────

  function renderTopRailStatus() {
    const openTrades = appState.openTrades || [];
    const segDot = $("segLiveDot");
    if (segDot) segDot.classList.toggle("hidden", openTrades.length === 0);

    // Compact Status Chip: green "Capturing" | clickable red "Open chart"
    const chip = $("statusChip");
    const chipText = $("statusChipText");
    const doc = appState.connectionDoctor;
    const siteBanner = $("siteAccessBanner");
    if (chip && chipText) {
      const st = doc ? doc.state || doc.status : null;
      const isCapturing = st === "green" || openTrades.length > 0;
      chip.classList.toggle("capturing", isCapturing);
      chip.classList.toggle("disconnected", !isCapturing);
      chipText.textContent = isCapturing ? "Capturing" : "Open chart";
      const actType = (doc && ((doc.action && doc.action.type) || doc.actionType)) || "open_tradingview";
      chip.dataset.actionType = isCapturing ? "none" : actType;
    }
    if (siteBanner) {
      siteBanner.classList.toggle("hidden", !(doc && doc.siteAccessLimited));
    }

    // Sync Chip
    const syncChip = $("syncBadge");
    const syncText = $("syncChipText");
    const driveConnected = Boolean(appState.hasAuthToken) && !Boolean(appState.authExpired);
    const pendingCount = Number(appState.pendingSyncCount || 0);
    if (syncChip && syncText) {
      syncChip.classList.remove("synced", "needs-auth", "syncing");
      if (driveConnected) {
        if (pendingCount === 0) {
          syncText.textContent = "Synced";
          syncChip.classList.add("synced");
        } else {
          syncText.textContent = `Sync ${pendingCount}`;
          syncChip.classList.add("syncing");
        }
      } else {
        syncText.textContent = "Sign in";
        syncChip.classList.add("needs-auth");
      }
    }

    if ($("framesCount")) $("framesCount").textContent = String(appState.rawFramesCount || 0);
    if ($("traceCount")) $("traceCount").textContent = String((appState.eventTrace || []).length);
  }

  // ─── LIVE TAB RENDERER (IDLE RING + 4 TILES | IN-TRADE R RING + LADDER + TIMELINE) ─

  function renderLiveIdleTiles() {
    const trades = appState.trades || [];
    const totalPnl = trades.reduce((a, t) => a + (typeof t.pnl === "number" ? t.pnl : 0), 0);
    const wins = trades.filter((t) => (t.pnl || 0) > 0.01).length;
    const winRate = trades.length ? `${Math.round((wins / trades.length) * 100)}%` : "—";
    const scored = trades.filter((t) => t.psychology && typeof t.psychology.disciplineScore === "number");
    const avgDisc = scored.length ? `${Math.round(scored.reduce((a, t) => a + t.psychology.disciplineScore, 0) / scored.length)}` : "—";

    const pnlEl = $("liveTilePnl");
    if (pnlEl) {
      pnlEl.textContent = fmtMoney(totalPnl, true);
      pnlEl.className = `stat-tile-val num ${totalPnl > 0.01 ? "pos" : totalPnl < -0.01 ? "neg" : ""}`;
    }
    if ($("liveTileTrades")) $("liveTileTrades").textContent = String(trades.length);
    if ($("liveTileWinRate")) $("liveTileWinRate").textContent = winRate;
    if ($("liveTileDisc")) $("liveTileDisc").textContent = avgDisc;

    const doc = appState.connectionDoctor;
    const st = doc ? doc.state || doc.status : null;
    if ($("idleStatusLabel")) {
      $("idleStatusLabel").textContent = st === "green" ? "Listening for trades" : "Standing by";
    }
  }

  function dirArrowSvg(isShort) {
    return isShort
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="7" y1="7" x2="17" y2="17"></line><polyline points="17 7 17 17 7 17"></polyline></svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="7" y1="17" x2="17" y2="7"></line><polyline points="7 7 17 7 17 17"></polyline></svg>`;
  }

  function buildPriceLadderHtml(trade, mkt) {
    const isShort = trade.side === "short";
    const rungs = [];
    if (typeof trade.currentTp === "number" && trade.currentTp > 0) {
      rungs.push({ kind: "tp", tag: "TP", price: trade.currentTp });
    }
    if (typeof mkt === "number" && Number.isFinite(mkt)) {
      rungs.push({ kind: "live-px", tag: "Live", price: mkt });
    }
    if (typeof trade.averageEntry === "number" && Number.isFinite(trade.averageEntry)) {
      rungs.push({ kind: "entry", tag: "Entry", price: trade.averageEntry });
    }
    if (typeof trade.currentSl === "number" && trade.currentSl > 0) {
      rungs.push({ kind: "sl", tag: "SL", price: trade.currentSl });
    }
    // Sort descending by price (top = higher price, bottom = lower price)
    rungs.sort((a, b) => b.price - a.price);

    return `
      <div class="ladder-header">
        <span>Price Ladder</span>
        <span>${isShort ? "Short" : "Long"}</span>
      </div>
      <div class="ladder-track-wrap">
        <div class="ladder-rail" aria-hidden="true"></div>
        ${rungs
          .map(
            (r) => `
          <div class="ladder-rung ${r.kind}">
            <span class="ladder-tag">${r.tag}</span>
            <span class="ladder-price num">${fmtPrice(r.price)}</span>
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  function buildLiveTimelineHtml(trade) {
    const items = [];
    if (trade.entryTimeMs) {
      items.push({
        ts: trade.entryTimeMs,
        dot: "gold",
        label: `Entered ${trade.totalQuantity ?? trade.remainingQuantity ?? 1}`,
        val: fmtPrice(trade.averageEntry),
      });
    }
    (trade.slModifications || []).forEach((m, idx) => {
      items.push({
        ts: m.commitTime || m.tsMs || 0,
        dot: "violet",
        label: `SL ${idx + 1} · ${humanBand(m.positionBand, m.widened)}`,
        val: fmtPrice(m.toPrice ?? m.newPrice),
      });
    });
    (trade.partials || []).forEach((p, idx) => {
      items.push({
        ts: p.tsMs || 0,
        dot: "teal",
        label: `Partial ${p.partialNumber || idx + 1} (-${p.qty})`,
        val: fmtMoney(p.pnl, true),
      });
    });
    (trade.scaleIns || []).forEach((s, idx) => {
      items.push({
        ts: s.tsMs || 0,
        dot: "blue",
        label: `Add ${idx + 1} (+${s.qty})`,
        val: fmtPrice(s.price),
      });
    });
    items.sort((a, b) => b.ts - a.ts);

    return `
      <div class="ladder-header">
        <span>Actions</span>
        <span class="num">${items.length}</span>
      </div>
      <div class="action-timeline">
        ${items
          .slice(0, 6)
          .map(
            (it) => `
          <div class="timeline-item">
            <div class="timeline-item-left">
              <span class="timeline-dot ${it.dot}" aria-hidden="true"></span>
              <span class="timeline-label">${esc(it.label)}</span>
            </div>
            <span class="timeline-val num">${esc(it.val)}</span>
          </div>`
          )
          .join("")}
      </div>
    `;
  }

  function renderLive() {
    const list = $("openPositionsList");
    const idle = $("liveIdleState");
    if (!list || !idle) return;

    const openTrades = appState.openTrades || [];
    if (openTrades.length === 0) {
      list.innerHTML = "";
      idle.classList.remove("hidden");
      renderLiveIdleTiles();
      return;
    }

    idle.classList.add("hidden");
    const currentIds = new Set(openTrades.map((t) => t.id));
    for (const child of Array.from(list.children)) {
      if (!currentIds.has(child.dataset.tradeId)) child.remove();
    }

    const RING_C = 2 * Math.PI * 60; // 376.99

    for (const t of openTrades) {
      const live = t.live || {};
      const pnl = typeof live.totalOpenNet === "number" ? live.totalOpenNet : typeof live.unrealizedPnl === "number" ? live.unrealizedPnl : 0;
      const liveR = typeof live.liveR === "number" && Number.isFinite(live.liveR) ? live.liveR : null;
      const mkt = live.price ?? t.lastMarketPrice ?? t.averageEntry;
      const holdMs = t.entryTimeMs ? Math.max(0, Date.now() - t.entryTimeMs) : 0;
      const adjusting = t.adjusting || live.adjusting || null;
      const isShort = t.side === "short";

      let card = list.querySelector(`[data-trade-id="${CSS.escape(t.id)}"]`);
      if (!card) {
        card = document.createElement("article");
        card.className = "eb-card live-trade-card";
        card.dataset.tradeId = t.id;
        card.innerHTML = `
          <div class="live-trade-head">
            <div class="live-sym-group">
              <span class="dir-circle ${isShort ? "short" : "long"}">${dirArrowSvg(isShort)}</span>
              <span class="live-symbol">${esc(t.symbol)}</span>
              <span class="live-qty-tag num js-qty">${t.remainingQuantity ?? t.totalQuantity ?? 1}</span>
              <span class="live-qty-tag">${t.platform === "vest" ? "Vest" : "TV"}</span>
            </div>
            <div class="js-adjusting-slot"></div>
          </div>

          <div class="live-body-grid">
            <div class="live-r-panel">
              <div class="live-r-ring-wrap">
                <svg class="live-r-svg" viewBox="0 0 144 144" width="144" height="144">
                  <circle class="live-r-track" cx="72" cy="72" r="60"></circle>
                  <circle class="live-r-arc js-r-arc" cx="72" cy="72" r="60"></circle>
                </svg>
                <div class="live-r-center">
                  <strong class="live-r-big num js-r-big">0.00R</strong>
                  <span class="label-xs num js-hold">0s</span>
                </div>
              </div>
              <div class="live-pnl-roller js-roller" aria-live="polite"></div>
              <div class="live-mini-meta num js-excursion"></div>
            </div>

            <div class="ladder-panel js-ladder"></div>
            <div class="timeline-panel js-timeline"></div>
          </div>
        `;
        list.appendChild(card);
      }

      card.querySelector(".js-qty").textContent = String(t.remainingQuantity ?? t.totalQuantity ?? 1);
      const adjSlot = card.querySelector(".js-adjusting-slot");
      if (adjusting && adjusting.kind) {
        adjSlot.innerHTML = `<span class="adjusting-pill">Adjusting ${esc(adjusting.kind)} · ${fmtPrice(adjusting.previewPrice)}</span>`;
      } else {
        adjSlot.innerHTML = `<span class="label-xs num">${fmtPrice(mkt)}</span>`;
      }

      // Update Live R Ring (0..3R scale for arc fill)
      const rValEl = card.querySelector(".js-r-big");
      const rArc = card.querySelector(".js-r-arc");
      if (liveR != null) {
        rValEl.textContent = fmtR(liveR);
        rValEl.className = `live-r-big num js-r-big ${liveR > 0.005 ? "pos" : liveR < -0.005 ? "neg" : ""}`;
        const frac = Math.min(1, Math.max(0.06, Math.abs(liveR) / 2.5));
        rArc.style.strokeDasharray = String(RING_C);
        rArc.style.strokeDashoffset = String(RING_C * (1 - frac));
        rArc.classList.toggle("pos", liveR > 0.005);
        rArc.classList.toggle("neg", liveR < -0.005);
      } else {
        rValEl.textContent = "—";
        rValEl.className = "live-r-big num js-r-big";
        rArc.style.strokeDashoffset = String(RING_C * 0.85);
        rArc.classList.remove("pos", "neg");
      }

      card.querySelector(".js-hold").textContent = fmtDuration(holdMs);
      updateDigitRoller(card.querySelector(".js-roller"), t.id, pnl);
      card.querySelector(".js-excursion").textContent = `MFE ${fmtPts(live.mfePoints ?? 0)} · MAE ${fmtPts(-(live.maePoints ?? 0))}`;
      card.querySelector(".js-ladder").innerHTML = buildPriceLadderHtml(t, mkt);
      card.querySelector(".js-timeline").innerHTML = buildLiveTimelineHtml(t);
    }
  }

  // ─── JOURNAL TAB RENDERER (GROUPED BY DAY) ─────────────────────────────────

  function updateFilterActiveDot() {
    const active =
      filters.platform !== "all" ||
      filters.symbol !== "all" ||
      filters.date !== "all" ||
      filters.tag !== "all" ||
      Boolean(filters.search) ||
      filters.sort !== "newest";
    const dot = $("filterActiveDot");
    const btn = $("filterToggleBtn");
    if (dot) dot.classList.toggle("hidden", !active);
    if (btn) btn.classList.toggle("active", active);
  }

  function getFilteredTrades() {
    const now = Date.now();
    const list = (appState.trades || []).filter((t) => {
      if (!t) return false;
      if (filters.quick === "win" && !((t.pnl || 0) > 0.01 || t.outcome === "win")) return false;
      if (filters.quick === "loss" && !((t.pnl || 0) < -0.01 || t.outcome === "loss")) return false;
      if (filters.quick === "starred" && !t.starred) return false;

      if (filters.platform !== "all" && (t.brokerSource || (t.captureSource && t.captureSource.platform)) !== filters.platform) return false;
      if (filters.symbol !== "all" && t.instrument !== filters.symbol) return false;
      if (filters.tag !== "all" && !(Array.isArray(t.tags) && t.tags.includes(filters.tag))) return false;
      if (filters.date !== "all") {
        const ts = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || (t.captureSource && t.captureSource.exitTimeMs) || 0;
        const dayMs = 86400000;
        if (filters.date === "today" && (t.date || nyDateKey(ts)) !== nyDateKey(now)) return false;
        if (filters.date === "7d" && now - ts > 7 * dayMs) return false;
        if (filters.date === "30d" && now - ts > 30 * dayMs) return false;
      }
      if (filters.search) {
        const q = filters.search.toLowerCase();
        const hay = [t.instrument, t.direction, t.notes, t.userNotes, (t.tags || []).join(" "), t.psychology && t.psychology.verdict]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (filters.sort === "oldest") return (a.createdAt || 0) - (b.createdAt || 0);
      if (filters.sort === "pnl_desc") return (b.pnl || 0) - (a.pnl || 0);
      if (filters.sort === "pnl_asc") return (a.pnl || 0) - (b.pnl || 0);
      if (filters.sort === "score_desc") return ((b.psychology && b.psychology.disciplineScore) || 0) - ((a.psychology && a.psychology.disciplineScore) || 0);
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    return list;
  }

  function populateFilterSelects() {
    const trades = appState.trades || [];
    const symSel = $("symbolFilter");
    const tagSel = $("tagFilter");
    if (symSel) {
      const syms = Array.from(new Set(trades.map((t) => t.instrument).filter(Boolean))).sort();
      const cur = symSel.value;
      symSel.innerHTML = `<option value="all">All Symbols</option>` + syms.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
      if (syms.includes(cur)) symSel.value = cur;
    }
    if (tagSel) {
      const tags = Array.from(new Set(trades.flatMap((t) => (Array.isArray(t.tags) ? t.tags : [])))).sort();
      const cur = tagSel.value;
      tagSel.innerHTML = `<option value="all">All Tags</option>` + tags.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
      if (tags.includes(cur)) tagSel.value = cur;
    }
  }

  function renderScoreRingSvg(score, tooShort) {
    const C = 2 * Math.PI * 14; // 87.96
    const pct = !tooShort && typeof score === "number" ? Math.max(0, Math.min(100, score)) / 100 : 0;
    const offset = C * (1 - pct);
    const label = !tooShort && typeof score === "number" ? String(score) : "—";
    return `
      <div class="row-score-ring" aria-label="Discipline ${label}">
        <svg viewBox="0 0 34 34" width="34" height="34">
          <circle class="row-score-track" cx="17" cy="17" r="14"></circle>
          <circle class="row-score-arc" cx="17" cy="17" r="14" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
        </svg>
        <span class="row-score-val num">${label}</span>
      </div>
    `;
  }

  function renderJournal() {
    populateFilterSelects();
    updateFilterActiveDot();
    const listEl = $("tradesList");
    const emptyEl = $("emptyState");
    if (!listEl || !emptyEl) return;

    const filtered = getFilteredTrades();
    if (filtered.length === 0) {
      listEl.innerHTML = "";
      listEl.classList.add("hidden");
      emptyEl.classList.remove("hidden");
      return;
    }
    listEl.classList.remove("hidden");
    emptyEl.classList.add("hidden");

    // Group trades by NY date preserving sort order of first appearance
    const dayOrder = [];
    const byDay = new Map();
    for (const t of filtered) {
      const entryTs = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || Date.now();
      const dKey = t.date || nyDateKey(entryTs);
      if (!byDay.has(dKey)) {
        byDay.set(dKey, []);
        dayOrder.push(dKey);
      }
      byDay.get(dKey).push(t);
    }

    listEl.innerHTML = dayOrder
      .map((dKey) => {
        const dayTrades = byDay.get(dKey) || [];
        const dayPnl = dayTrades.reduce((a, t) => a + (typeof t.pnl === "number" ? t.pnl : 0), 0);
        const dayPnlCls = dayPnl > 0.01 ? "pos" : dayPnl < -0.01 ? "neg" : "muted";

        const rowsHtml = dayTrades
          .map((t) => {
            const pnl = typeof t.pnl === "number" ? t.pnl : 0;
            const pnlClass = pnl > 0.01 ? "pos" : pnl < -0.01 ? "neg" : "";
            const isShort = t.direction === "short";
            const score = t.psychology && typeof t.psychology.disciplineScore === "number" ? t.psychology.disciplineScore : null;
            const tooShort = Boolean(t.psychology && t.psychology.tooShort);
            const holdMs = t.execution && t.execution.timing ? t.execution.timing.timeInTradeMs : null;
            const entryTs = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt;
            const derived = deriveTrade(t);
            const slCount = derived ? derived.slMoveCount : ((t.execution && t.execution.slModifications && t.execution.slModifications.length) || 0);
            const partCount = (t.execution && t.execution.partials && t.execution.partials.length) || 0;
            const isTracking = Boolean(t.postExit && t.postExit.status === "tracking");
            const rInit = derived ? derived.risk.rInitial : null;
            const rMax = derived ? derived.risk.rMaxRisk : null;
            const rHeadlineText = rInit != null ? fmtR(rInit) : "unknown";
            const rMaxLine = rInit != null && rMax != null && Math.abs(rMax - rInit) >= 0.01 ? `<span class="trade-r-sub num muted" style="font-size:10.5px;">Max ${fmtR(rMax)}</span>` : "";

            const chips = [];
            chips.push(`
              <span class="icon-chip blue num">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>
                ${fmtTimeShort(entryTs)}${holdMs != null ? ` · ${fmtDuration(holdMs)}` : ""}
              </span>
            `);
            if (slCount > 0) {
              chips.push(`
                <span class="icon-chip violet num">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="4" y1="10" x2="4" y2="3"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="12" y1="8" x2="12" y2="3"></line><line x1="20" y1="21" x2="20" y2="16"></line><line x1="20" y1="12" x2="20" y2="3"></line></svg>
                  ${slCount} SL
                </span>
              `);
            }
            if (partCount > 0) {
              chips.push(`
                <span class="icon-chip teal num">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline></svg>
                  ${partCount}P
                </span>
              `);
            }
            if (isTracking) {
              chips.push(`<span class="icon-chip tracking">Tracking</span>`);
            }

            return `
              <button class="trade-row-card" data-open-trade="${esc(t.id)}" type="button">
                <div class="trade-row-left">
                  <span class="dir-circle ${isShort ? "short" : "long"}">${dirArrowSvg(isShort)}</span>
                  <div class="trade-sym-block">
                    <div class="trade-sym-line">
                      <span class="trade-sym">${esc(t.instrument || "TRADE")}</span>
                      <span class="trade-qty num">&times;${t.quantity || 1}</span>
                      ${t.starred ? `<span class="gold" aria-label="Starred">★</span>` : ""}
                    </div>
                    <div class="trade-chips-row">${chips.join("")}</div>
                  </div>
                </div>
                <div class="trade-row-right">
                  ${renderScoreRingSvg(score, tooShort)}
                  <div class="trade-pnl-col">
                    <span class="trade-pnl-main num ${pnlClass}">${fmtMoney(pnl, true)}</span>
                    <span class="trade-r-sub num">${rHeadlineText}</span>
                    ${rMaxLine}
                  </div>
                </div>
              </button>
            `;
          })
          .join("");

        return `
          <div class="day-group">
            <div class="day-group-head">
              <span class="day-group-date">${esc(fmtDayHeading(dKey))}</span>
              <div class="day-group-right num">
                <span class="muted">${dayTrades.length} trade${dayTrades.length === 1 ? "" : "s"}</span>
                <span class="${dayPnlCls}">${fmtMoney(dayPnl, true)}</span>
              </div>
            </div>
            <div class="day-rows-list">${rowsHtml}</div>
          </div>
        `;
      })
      .join("");
  }

  // ─── INSIGHTS TAB RENDERER (PERFORMANCE | BEHAVIOUR | TIME) ────────────────

  function renderSplitEquityCurve(trades) {
    const host = $("equityChartContainer");
    if (!host) return;
    if (trades.length === 0) {
      host.innerHTML = `<div style="height:130px;display:flex;align-items:center;justify-content:center;" class="label-xs">No closed trades</div>`;
      return;
    }

    let cum = 0;
    const pts = [{ x: 0, y: 0 }];
    trades.forEach((t, i) => {
      cum += t.pnl || 0;
      pts.push({ x: i + 1, y: cum });
    });

    const W = 760;
    const H = 152;
    const padX = 12;
    const padY = 14;
    const minY = Math.min(0, ...pts.map((p) => p.y));
    const maxY = Math.max(0, ...pts.map((p) => p.y));
    const span = Math.max(maxY - minY, 10);

    const sx = (i) => padX + (i / Math.max(1, pts.length - 1)) * (W - padX * 2);
    const sy = (v) => padY + (1 - (v - minY) / span) * (H - padY * 2);
    const zeroY = sy(0);

    const polyPts = pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
    const areaPts = `${sx(0).toFixed(1)},${zeroY.toFixed(1)} ${polyPts} ${sx(pts.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
    const last = pts[pts.length - 1];
    const lastCol = last.y >= 0 ? "var(--eb-profit)" : "var(--eb-loss)";

    host.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Equity curve">
        <defs>
          <clipPath id="ebEqAbove">
            <rect x="0" y="0" width="${W}" height="${Math.max(0, zeroY).toFixed(1)}" />
          </clipPath>
          <clipPath id="ebEqBelow">
            <rect x="0" y="${zeroY.toFixed(1)}" width="${W}" height="${Math.max(0, H - zeroY).toFixed(1)}" />
          </clipPath>
          <linearGradient id="ebEqGradPos" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--eb-profit)" stop-opacity="0.28" />
            <stop offset="100%" stop-color="var(--eb-profit)" stop-opacity="0.02" />
          </linearGradient>
          <linearGradient id="ebEqGradNeg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--eb-loss)" stop-opacity="0.02" />
            <stop offset="100%" stop-color="var(--eb-loss)" stop-opacity="0.28" />
          </linearGradient>
        </defs>
        <line x1="${padX}" y1="${zeroY.toFixed(1)}" x2="${W - padX}" y2="${zeroY.toFixed(1)}" stroke="var(--eb-line-strong)" stroke-dasharray="3 4" />
        <g clip-path="url(#ebEqAbove)">
          <polygon points="${areaPts}" fill="url(#ebEqGradPos)" />
          <polyline points="${polyPts}" fill="none" stroke="var(--eb-profit)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        </g>
        <g clip-path="url(#ebEqBelow)">
          <polygon points="${areaPts}" fill="url(#ebEqGradNeg)" />
          <polyline points="${polyPts}" fill="none" stroke="var(--eb-loss)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
        </g>
        <circle cx="${sx(last.x).toFixed(1)}" cy="${sy(last.y).toFixed(1)}" r="4.5" fill="${lastCol}" stroke="var(--eb-surface)" stroke-width="2" />
      </svg>
    `;
  }

  function renderDailyCalendarBoxes(byDay, trades) {
    const grid = $("dailyCalendarBoxes");
    const monthLbl = $("calMonthLabel");
    if (!grid) return;

    // Anchor calendar to latest trade date or today (NY)
    const latestTs = trades.length
      ? Math.max(...trades.map((t) => (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || 0))
      : Date.now();
    const anchorParts = getNyParts(latestTs || Date.now());
    const year = Number(anchorParts.year);
    const monthIdx = Number(anchorParts.month) - 1;
    const anchorDate = new Date(Date.UTC(year, monthIdx, 1, 12, 0, 0));
    if (monthLbl) monthLbl.textContent = nyMonthFmt.format(anchorDate);

    const firstDow = new Date(Date.UTC(year, monthIdx, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const cells = [];

    for (let b = 0; b < firstDow; b++) {
      cells.push(`<div class="cal-box" style="opacity:0.25;pointer-events:none;"></div>`);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${year}-${String(monthIdx + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const info = byDay.get(key);
      const val = info ? info.pnl : null;
      const cls = val == null ? "" : val > 0.01 ? "pos" : val < -0.01 ? "neg" : "";
      const valCls = val == null ? "muted" : val > 0.01 ? "pos" : val < -0.01 ? "neg" : "muted";
      cells.push(`
        <div class="cal-box ${cls}">
          <span class="cal-box-day num">${d}</span>
          <span class="cal-box-val num ${valCls}">${val != null ? fmtCompactMoney(val) : ""}</span>
        </div>
      `);
    }
    grid.innerHTML = cells.join("");
  }

  function renderBehaviourCards(trades) {
    const grid = $("behaviourCardsGrid");
    if (!grid) return;

    const summary = window.EdgeBookTradeAnalytics && typeof window.EdgeBookTradeAnalytics.computeBehaviourSummary === "function"
      ? window.EdgeBookTradeAnalytics.computeBehaviourSummary(trades)
      : null;

    const emptyStat = { count: 0, cost: null };
    const s = summary || {
      slWidened: emptyStat,
      earlyPartials: emptyStat,
      averagingDown: emptyStat,
      prematureBe: emptyStat,
      profitTrail: emptyStat,
      overManaged: emptyStat,
    };

    const cards = [
      {
        name: "SL Widened",
        count: s.slWidened.count,
        cost: s.slWidened.cost,
        tone: "violet",
        icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>`,
      },
      {
        name: "Early Partials",
        count: s.earlyPartials.count,
        cost: s.earlyPartials.cost,
        tone: "blue",
        icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"></polygon><polyline points="2 17 12 22 22 17"></polyline></svg>`,
      },
      {
        name: "Averaging Down",
        count: s.averagingDown.count,
        cost: s.averagingDown.cost,
        tone: "violet",
        icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="5" x2="12" y2="19"></line><polyline points="19 12 12 19 5 12"></polyline></svg>`,
      },
      {
        name: "Premature BE",
        count: s.prematureBe.count,
        cost: s.prematureBe.cost,
        tone: "gold",
        icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="5" y1="12" x2="19" y2="12"></line></svg>`,
      },
      {
        name: "Profit Trail",
        count: s.profitTrail.count,
        cost: s.profitTrail.cost,
        tone: "teal",
        icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>`,
      },
      {
        name: "3+ SL Moves",
        count: s.overManaged.count,
        cost: s.overManaged.cost,
        tone: "blue",
        icon: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="21" x2="4" y2="14"></line><line x1="12" y1="21" x2="12" y2="12"></line><line x1="20" y1="21" x2="20" y2="16"></line></svg>`,
      },
    ];

    grid.innerHTML = cards
      .map((c) => {
        const hasCost = typeof c.cost === "number" && Number.isFinite(c.cost);
        const costText = c.count === 0 ? "—" : hasCost ? fmtMoney(c.cost, true) : "unknown";
        const costCls = !hasCost || c.count === 0 ? "muted" : c.cost > 0.01 ? "pos" : c.cost < -0.01 ? "neg" : "muted";
        return `
          <article class="eb-card behaviour-card">
            <div class="behaviour-head">
              <span class="behaviour-name">${esc(c.name)}</span>
              <span class="icon-badge ${c.tone}" aria-hidden="true">${c.icon}</span>
            </div>
            <div class="behaviour-stats">
              <strong class="behaviour-count num">${c.count}</strong>
              <span class="behaviour-cost num ${costCls}">${costText}</span>
            </div>
          </article>
        `;
      })
      .join("");
  }

  function renderInsights() {
    const trades = (appState.trades || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const scored = trades.filter((t) => t.psychology && typeof t.psychology.disciplineScore === "number");
    const avgScore = scored.length ? Math.round(scored.reduce((a, t) => a + t.psychology.disciplineScore, 0) / scored.length) : 0;

    const wins = trades.filter((t) => (t.pnl || 0) > 0.01);
    const losses = trades.filter((t) => (t.pnl || 0) < -0.01);
    const winRate = trades.length ? Math.round((wins.length / trades.length) * 100) : null;
    const totalPnl = trades.reduce((a, t) => a + (t.pnl || 0), 0);
    const rs = trades
      .map((t) => {
        const d = deriveTrade(t);
        return d ? d.risk.rInitial : null;
      })
      .filter((v) => typeof v === "number" && Number.isFinite(v));
    const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
    const expectancy = trades.length ? totalPnl / trades.length : null;
    const totalFees = trades.reduce((a, t) => a + (t.fees || 0), 0);
    const grossWin = wins.reduce((a, t) => a + (t.pnl || 0), 0);
    const grossLoss = Math.abs(losses.reduce((a, t) => a + (t.pnl || 0), 0));
    const profitFactor = grossLoss > 0.01 ? (grossWin / grossLoss).toFixed(2) : grossWin > 0 ? "∞" : "—";

    // Gold Hero
    const heroPnl = $("insHeroPnl");
    if (heroPnl) {
      heroPnl.textContent = fmtMoney(totalPnl, true);
      heroPnl.className = `gold-hero-pnl num ${totalPnl > 0.01 ? "pos" : totalPnl < -0.01 ? "neg" : ""}`;
    }
    if ($("insHeroSub")) {
      $("insHeroSub").textContent = `${trades.length} trade${trades.length === 1 ? "" : "s"} · ${wins.length}W / ${losses.length}L`;
    }

    const RING_C = 2 * Math.PI * 34; // 213.63
    const winRing = $("insWinRingCircle");
    if (winRing) {
      winRing.style.strokeDasharray = String(RING_C);
      winRing.style.strokeDashoffset = String(RING_C * (1 - (winRate != null ? winRate / 100 : 0)));
    }
    if ($("insWinRingVal")) $("insWinRingVal").textContent = winRate != null ? `${winRate}%` : "—";

    const discRing = $("insDiscRingCircle");
    if (discRing) {
      discRing.style.strokeDasharray = String(RING_C);
      discRing.style.strokeDashoffset = String(RING_C * (1 - (scored.length ? avgScore / 100 : 0)));
    }
    if ($("insDiscRingVal")) $("insDiscRingVal").textContent = scored.length ? String(avgScore) : "—";

    renderSplitEquityCurve(trades);

    // 4 Stat Tiles
    const avgREl = $("insAvgR");
    if (avgREl) {
      avgREl.textContent = avgR != null ? fmtR(avgR) : "—";
      avgREl.className = `stat-tile-val num ${avgR != null && avgR > 0 ? "pos" : avgR != null && avgR < 0 ? "neg" : ""}`;
    }
    const expEl = $("insExpectancy");
    if (expEl) {
      expEl.textContent = expectancy != null ? fmtMoney(expectancy, true) : "—";
      expEl.className = `stat-tile-val num ${expectancy != null && expectancy > 0 ? "pos" : expectancy != null && expectancy < 0 ? "neg" : ""}`;
    }
    if ($("insProfitFactor")) $("insProfitFactor").textContent = profitFactor;
    if ($("insTotalFees")) $("insTotalFees").textContent = fmtMoney(totalFees, false);

    // Group by NY day
    const byDay = new Map();
    trades.forEach((t) => {
      const ts = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || Date.now();
      const key = t.date || nyDateKey(ts);
      const prev = byDay.get(key) || { pnl: 0, count: 0 };
      prev.pnl += t.pnl || 0;
      prev.count += 1;
      byDay.set(key, prev);
    });
    renderDailyCalendarBoxes(byDay, trades);

    // Behaviour sub-view
    renderBehaviourCards(trades);

    const tagCounts = new Map();
    trades.forEach((t) => (t.tags || []).forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)));
    const topTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const maxTag = topTags.length ? topTags[0][1] : 1;
    if ($("topTagsList")) {
      $("topTagsList").innerHTML = topTags.length
        ? topTags
            .map(
              ([tag, cnt]) => `
            <div class="bar-item">
              <div class="bar-item-head"><span>${esc(tag)}</span><span class="num muted">${cnt}</span></div>
              <div class="bar-track"><div class="bar-fill" style="width:${Math.round((cnt / maxTag) * 100)}%"></div></div>
            </div>`
            )
            .join("")
        : `<span class="label-xs">No tags yet</span>`;
    }

    // Time sub-view: NY Sessions
    const buckets = [
      { label: "Pre-Market", pnl: 0, count: 0, wins: 0 },
      { label: "NY Open · 9:30–11:30", pnl: 0, count: 0, wins: 0 },
      { label: "Midday · 11:30–14:00", pnl: 0, count: 0, wins: 0 },
      { label: "PM Close · 14:00+", pnl: 0, count: 0, wins: 0 },
    ];
    trades.forEach((t) => {
      const p = getNyParts((t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || Date.now());
      const mins = Number(p.hour) * 60 + Number(p.minute);
      const idx = mins < 9 * 60 + 30 ? 0 : mins < 11 * 60 + 30 ? 1 : mins < 14 * 60 ? 2 : 3;
      buckets[idx].pnl += t.pnl || 0;
      buckets[idx].count += 1;
      if ((t.pnl || 0) > 0.01) buckets[idx].wins += 1;
    });
    const maxTod = Math.max(10, ...buckets.map((b) => Math.abs(b.pnl)));
    if ($("todList")) {
      $("todList").innerHTML = buckets
        .map((b) => {
          const wr = b.count ? `${Math.round((b.wins / b.count) * 100)}%` : "—";
          const cls = b.count === 0 ? "muted" : b.pnl >= 0 ? "pos" : "neg";
          const fill = b.pnl >= 0 ? "var(--eb-profit)" : "var(--eb-loss)";
          return `
            <div class="session-card">
              <div class="session-card-head">
                <span>${esc(b.label)}</span>
                <span class="num ${cls}">${b.count ? fmtMoney(b.pnl, true) : "—"}</span>
              </div>
              <div class="bar-track"><div class="bar-fill" style="width:${b.count ? Math.max(6, Math.round((Math.abs(b.pnl) / maxTod) * 100)) : 0}%;background:${fill}"></div></div>
              <span class="label-xs num">${b.count} trade${b.count === 1 ? "" : "s"} · ${wr} win</span>
            </div>
          `;
        })
        .join("");
    }

    // 35-Day Activity Boxes
    const heat = $("calendarHeatmap");
    if (heat) {
      const cells = [];
      const nowMs = Date.now();
      for (let i = 34; i >= 0; i--) {
        const ts = nowMs - i * 86400000;
        const p = getNyParts(ts);
        const key = `${p.year}-${p.month}-${p.day}`;
        const info = byDay.get(key);
        const val = info ? info.pnl : null;
        const cls = val == null ? "" : val > 0.01 ? "pos" : val < -0.01 ? "neg" : "";
        const valCls = val == null ? "muted" : val > 0.01 ? "pos" : val < -0.01 ? "neg" : "muted";
        cells.push(`
          <div class="cal-box ${cls}">
            <span class="cal-box-day num">${Number(p.day)}</span>
            <span class="cal-box-val num ${valCls}">${val != null ? fmtCompactMoney(val) : ""}</span>
          </div>
        `);
      }
      heat.innerHTML = cells.join("");
    }
  }

  // ─── REPLAY CHART & DETAIL BOTTOM SHEET ────────────────────────────────────

  function renderReplaySvg(trade, scrubIndex) {
    const exec = trade.execution || {};
    const fallbackEntryPrice = Number.isFinite(Number(trade.entryPrice)) ? Number(trade.entryPrice) : 0;
    const fallbackExitPrice = Number.isFinite(Number(trade.exitPrice)) ? Number(trade.exitPrice) : fallbackEntryPrice;
    const fallbackT0 = Number.isFinite(Number(trade.captureSource && trade.captureSource.entryTimeMs))
      ? Number(trade.captureSource.entryTimeMs)
      : Number.isFinite(Number(trade.createdAt))
        ? Number(trade.createdAt) - 1000
        : Date.now() - 1000;
    const fallbackT1 = Number.isFinite(Number(trade.captureSource && trade.captureSource.exitTimeMs))
      ? Number(trade.captureSource.exitTimeMs)
      : Math.max(fallbackT0 + 1000, Number.isFinite(Number(trade.createdAt)) ? Number(trade.createdAt) : fallbackT0 + 1000);

    const rawPath = Array.isArray(exec.pricePath)
      ? exec.pricePath
          .map((p) => ({
            tsMs: Number(p && (p.tsMs ?? p.ts ?? p.t)),
            price: Number(p && (p.price ?? p.p)),
          }))
          .filter((p) => Number.isFinite(p.tsMs) && Number.isFinite(p.price))
      : [];
    const path = rawPath.length >= 2
      ? rawPath
      : [
          { tsMs: fallbackT0, price: fallbackEntryPrice },
          { tsMs: Math.max(fallbackT1, fallbackT0 + 1), price: fallbackExitPrice },
        ];

    const idx = Math.max(0, Math.min(path.length - 1, scrubIndex != null ? scrubIndex : path.length - 1));
    const visiblePath = path.slice(0, idx + 1);

    const W = 720, H = 200, padL = 16, padR = 94, padT = 20, padB = 22;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const prices = path.map((p) => p.price).concat([fallbackEntryPrice, fallbackExitPrice]).filter((v) => typeof v === "number" && Number.isFinite(v));
    let minP = prices.length ? Math.min(...prices) : 0;
    let maxP = prices.length ? Math.max(...prices) : 1;
    const span = Math.max(maxP - minP, Math.abs(fallbackEntryPrice || 1) * 0.0005, 1);
    minP -= span * 0.18;
    maxP += span * 0.18;

    const t0 = path[0].tsMs;
    const t1 = Math.max(path[path.length - 1].tsMs, t0 + 1);
    const xOf = (ts) => padL + Math.max(0, Math.min(1, (Number(ts) - t0) / Math.max(1, t1 - t0))) * plotW;
    const yOf = (px) => padT + (1 - Math.max(0, Math.min(1, (Number(px) - minP) / Math.max(1e-6, maxP - minP)))) * plotH;

    const rp = exec.riskPlan || {};
    const sl = rp.finalSl ?? rp.initialSl ?? trade.stopLoss;
    const tp = rp.finalTp ?? rp.initialTp ?? trade.takeProfit;
    const edgeBadges = [];
    const lines = [];

    if (typeof sl === "number" && Number.isFinite(sl)) {
      if (sl < minP) edgeBadges.push(`<span class="status-pill red">↓ SL ${fmtPrice(sl)}</span>`);
      else if (sl > maxP) edgeBadges.push(`<span class="status-pill red">↑ SL ${fmtPrice(sl)}</span>`);
      else {
        const ySl = yOf(sl);
        lines.push(`<line x1="${padL}" y1="${ySl.toFixed(1)}" x2="${W - padR}" y2="${ySl.toFixed(1)}" stroke="var(--eb-loss)" stroke-dasharray="4 4" stroke-opacity="0.7" />`);
        lines.push(`<text x="${W - padR + 6}" y="${(ySl + 4).toFixed(1)}" fill="var(--eb-loss)" font-size="11" font-weight="600">SL ${fmtPrice(sl)}</text>`);
      }
    }
    if (typeof tp === "number" && Number.isFinite(tp)) {
      if (tp < minP) edgeBadges.push(`<span class="status-pill green">↓ TP ${fmtPrice(tp)}</span>`);
      else if (tp > maxP) edgeBadges.push(`<span class="status-pill green">↑ TP ${fmtPrice(tp)}</span>`);
      else {
        const yTp = yOf(tp);
        lines.push(`<line x1="${padL}" y1="${yTp.toFixed(1)}" x2="${W - padR}" y2="${yTp.toFixed(1)}" stroke="var(--eb-profit)" stroke-dasharray="4 4" stroke-opacity="0.7" />`);
        lines.push(`<text x="${W - padR + 6}" y="${(yTp + 4).toFixed(1)}" fill="var(--eb-profit)" font-size="11" font-weight="600">TP ${fmtPrice(tp)}</text>`);
      }
    }

    const yEntry = yOf(fallbackEntryPrice);
    lines.push(`<line x1="${padL}" y1="${yEntry.toFixed(1)}" x2="${W - padR}" y2="${yEntry.toFixed(1)}" stroke="var(--eb-muted)" stroke-dasharray="2 3" stroke-opacity="0.55" />`);
    lines.push(`<rect x="${W - padR + 4}" y="${(yEntry - 9).toFixed(1)}" width="78" height="18" rx="9" fill="var(--eb-raised)" stroke="var(--eb-line-strong)" />`);
    lines.push(`<text x="${W - padR + 43}" y="${(yEntry + 4).toFixed(1)}" text-anchor="middle" fill="var(--eb-ink)" font-size="10.5" font-weight="600">Entry</text>`);

    const ptsStr = visiblePath.map((p) => `${xOf(p.tsMs).toFixed(1)},${yOf(p.price).toFixed(1)}`).join(" ");
    const firstX = xOf(visiblePath[0].tsMs).toFixed(1);
    const lastPt = visiblePath[visiblePath.length - 1];
    const lastX = xOf(lastPt.tsMs).toFixed(1);
    const lastY = yOf(lastPt.price).toFixed(1);
    const areaStr = `${firstX},${H - padB} ${ptsStr} ${lastX},${H - padB}`;
    const strokeCol = (trade.pnl || 0) >= 0 ? "var(--eb-profit)" : "var(--eb-loss)";

    const markers = [];
    (exec.slModifications || []).forEach((m) => {
      const mx = xOf(m.commitTime || m.tsMs || t0);
      const my = yOf(Number.isFinite(Number(m.marketPrice)) ? Number(m.marketPrice) : fallbackEntryPrice);
      markers.push(`<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4" fill="var(--eb-gold)" stroke="var(--eb-surface)" stroke-width="1.5" />`);
    });
    (exec.partials || []).forEach((p) => {
      const mx = xOf(p.tsMs || t0);
      const my = yOf(Number.isFinite(Number(p.price)) ? Number(p.price) : fallbackEntryPrice);
      markers.push(`<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.5" fill="var(--eb-teal)" stroke="var(--eb-surface)" stroke-width="1.5" />`);
    });

    const svg = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Trade replay">
        <defs>
          <linearGradient id="ebReplayGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeCol}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${strokeCol}" stop-opacity="0" />
          </linearGradient>
        </defs>
        ${lines.join("")}
        <polygon points="${areaStr}" fill="url(#ebReplayGrad)" />
        <polyline points="${ptsStr}" fill="none" stroke="${strokeCol}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        ${markers.join("")}
        <circle cx="${lastX}" cy="${lastY}" r="4.5" fill="${strokeCol}" stroke="var(--eb-surface)" stroke-width="2" />
      </svg>
    `;

    return { svg, edgeBadges: edgeBadges.join(""), pathLen: path.length, currentPt: lastPt };
  }

  function openTradeSheet(tradeId) {
    const trade = (appState.trades || []).find((t) => t && t.id === tradeId);
    if (!trade) return;
    openSheetTradeId = tradeId;
    stopReplay();

    const exec = trade.execution || {};
    const rp = exec.riskPlan || {};
    const timing = exec.timing || {};
    const res = exec.result || {};
    const psy = trade.psychology || {};
    const rec = trade.reconciliation || {};
    const pe = trade.postExit || null;
    const pnl = typeof trade.pnl === "number" ? trade.pnl : 0;
    const pnlClass = pnl > 0.01 ? "pos" : pnl < -0.01 ? "neg" : "";
    const replay = renderReplaySvg(trade);
    const derived = deriveTrade(trade);
    const risk = derived ? derived.risk : { initialRiskMoney: null, maxRiskMoney: null, rInitial: null, rMaxRisk: null };
    const split = derived ? derived.pnlSplit : null;
    const slTimeline = derived ? derived.slTimeline : [];
    const slMoveCount = derived ? derived.slMoveCount : ((exec.slModifications || []).length);
    const partials = exec.partials || [];
    const scaleIns = exec.scaleIns || [];
    const headlineRText = risk.rInitial != null ? fmtR(risk.rInitial) : "unknown";
    const maxRiskRLine = risk.rInitial != null && risk.rMaxRisk != null && Math.abs(risk.rMaxRisk - risk.rInitial) >= 0.01
      ? `<span class="label-xs num muted">Max-risk R: ${fmtR(risk.rMaxRisk)}</span>`
      : "";

    const sheetHtml = `
      <div class="sheet-header">
        <div class="sheet-header-left">
          <div class="trade-sym-line">
            <h2 class="card-title" id="sheetTitle" style="font-size:22px;">${esc(trade.instrument || "Trade")}</h2>
            <span class="dir-pill ${trade.direction === "short" ? "short" : "long"}">${trade.direction === "short" ? "Short" : "Long"} &middot; ${trade.quantity || 1}</span>
            ${rec.status === "verified" ? `<span class="status-pill green">Verified</span>` : `<span class="status-pill">Estimated</span>`}
          </div>
          <span class="label-xs num">${fmtDateTime((trade.captureSource && trade.captureSource.entryTimeMs) || trade.createdAt)} &middot; ${(exec.exitReason || trade.exitReason || "MANUAL").toUpperCase()}</span>
        </div>
        <div class="sheet-header-right">
          <strong class="sheet-pnl num ${pnlClass}">${fmtMoney(pnl, true)}</strong>
          <span class="label-sm num">${headlineRText}${rp.plannedRR != null ? ` / ${rp.plannedRR}R` : ""}</span>
          ${maxRiskRLine}
        </div>
      </div>

      <div class="replay-box">
        <div class="replay-top">
          <span class="card-title" style="font-size:13.5px;">Replay</span>
          <div class="replay-edge-badges">${replay.edgeBadges || `<span class="label-xs num">MFE ${fmtPts(res.mfe && res.mfe.points)} · MAE ${fmtPts(res.mae && -res.mae.points)}</span>`}</div>
        </div>
        <div id="replaySvgHost">${replay.svg}</div>
        <div class="replay-controls">
          <button class="pill-btn subtle" id="replayPlayBtn" type="button">Play</button>
          <input type="range" id="replayScrubber" class="replay-scrubber" min="0" max="${Math.max(0, replay.pathLen - 1)}" value="${Math.max(0, replay.pathLen - 1)}" aria-label="Replay scrubber" />
          <span class="replay-time num" id="replayTimeLabel">${fmtTimeSec(replay.currentPt && replay.currentPt.tsMs, false)}</span>
        </div>
      </div>

      <div>
        <h3 class="section-heading">Summary</h3>
        <div class="inset-group">
          <div class="inset-row"><span class="row-label">Entry → Exit</span><span class="row-value num">${fmtPrice(trade.entryPrice)} → ${fmtPrice(trade.exitPrice)}</span></div>
          <div class="inset-row"><span class="row-label">Initial / Max Risk</span><span class="row-value num">${risk.initialRiskMoney != null ? fmtMoney(risk.initialRiskMoney, false) : "unknown"} / ${risk.maxRiskMoney != null ? fmtMoney(risk.maxRiskMoney, false) : "unknown"}</span></div>
          <div class="inset-row"><span class="row-label">SL / TP</span><span class="row-value num">${rp.finalSl != null ? fmtPrice(rp.finalSl) : "None"} / ${rp.finalTp != null ? fmtPrice(rp.finalTp) : "No TP"}</span></div>
          <div class="inset-row"><span class="row-label">Gross / Fees</span><span class="row-value num">${fmtMoney(res.grossPnl ?? pnl, true)} / -${fmtMoney(trade.fees ?? 0, false)}</span></div>
          <div class="inset-row"><span class="row-label">Hold Time</span><span class="row-value num">${fmtDuration(timing.timeInTradeMs)}</span></div>
        </div>
      </div>

      ${split ? `
      <div>
        <h3 class="section-heading">P&amp;L Split <span class="label-xs muted" style="font-weight:400;">(partials vs ${split.partialBaselineKind === "initial_sl" ? "original SL" : "final exit"})</span></h3>
        <div class="inset-group">
          <div class="inset-row"><span class="row-label">Entry</span><span class="row-value num ${split.entry > 0.01 ? "pos" : split.entry < -0.01 ? "neg" : ""}">${fmtMoney(split.entry, true)}</span></div>
          <div class="inset-row"><span class="row-label">Adds</span><span class="row-value num ${split.adds > 0.01 ? "pos" : split.adds < -0.01 ? "neg" : "muted"}">${fmtMoney(split.adds, true)}</span></div>
          <div class="inset-row"><span class="row-label">Partials</span><span class="row-value num ${split.partials > 0.01 ? "pos" : split.partials < -0.01 ? "neg" : "muted"}">${fmtMoney(split.partials, true)}</span></div>
          <div class="inset-row"><span class="row-label">Stop widening</span><span class="row-value num ${split.stopWidening == null ? "muted" : split.stopWidening < -0.01 ? "neg" : split.stopWidening > 0.01 ? "pos" : "muted"}">${split.stopWidening != null ? fmtMoney(split.stopWidening, true) : "unknown"}</span></div>
          <div class="inset-row"><span class="row-label">Fees</span><span class="row-value num ${split.fees < -0.01 ? "neg" : "muted"}">${fmtMoney(split.fees, true)}</span></div>
          <div class="inset-row"><span class="row-label"><strong>Net P&amp;L</strong></span><span class="row-value num ${pnlClass}"><strong>${fmtMoney(split.netPnl, true)}</strong></span></div>
        </div>
      </div>` : ""}

      ${slTimeline.length > 0 ? `
      <div>
        <h3 class="section-heading">SL Timeline (${slMoveCount} move${slMoveCount === 1 ? "" : "s"})</h3>
        <div class="inset-group">
          ${(() => {
            let moveIdx = 0;
            return slTimeline.map((m) => {
              if (!m.isMove) {
                return `
                  <div class="inset-row stack">
                    <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                      <strong class="num" style="font-size:13.5px;">Initial stop: ${fmtPrice(m.toPrice)}</strong>
                      <span class="status-pill">Initial stop</span>
                    </div>
                    <div class="row-sub num">${fmtTimeSec(m.tsMs, false)}</div>
                  </div>`;
              }
              moveIdx += 1;
              const pillCls = m.widened ? "red" : m.kind === "LOCKED_PROFIT" ? "green" : "gold";
              return `
                <div class="inset-row stack">
                  <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                    <strong class="num" style="font-size:13.5px;">SL Move ${moveIdx}: ${fmtPrice(m.fromPrice)} → ${m.toPrice != null ? fmtPrice(m.toPrice) : "Removed"}</strong>
                    <span class="status-pill ${pillCls}">${esc(m.label)}</span>
                  </div>
                  <div class="row-sub num">${fmtTimeSec(m.tsMs, false)}${m.raw && m.raw.rawStepCount > 1 ? ` · ${m.raw.rawStepCount} steps coalesced` : ""}</div>
                </div>`;
            }).join("");
          })()}
        </div>
      </div>` : ""}

      ${partials.length > 0 || scaleIns.length > 0 ? `
      <div>
        <h3 class="section-heading">Partials &amp; Adds</h3>
        <div class="inset-group">
          ${partials.map((p, i) => `
            <div class="inset-row">
              <span class="row-label">Partial ${p.partialNumber || i + 1} (${p.qty} @ ${fmtPrice(p.price)})</span>
              <span class="row-value num ${(p.pnl || 0) >= 0 ? "pos" : "neg"}">${fmtMoney(p.pnl, true)}</span>
            </div>
          `).join("")}
          ${scaleIns.map((s, i) => `
            <div class="inset-row">
              <span class="row-label">Add ${i + 1} (+${s.qty} @ ${fmtPrice(s.price)})</span>
              <span class="row-value num">${fmtPrice(s.newAverageEntry ?? s.avgEntryAfter)}</span>
            </div>
          `).join("")}
        </div>
      </div>` : ""}

      ${pe ? `
      <div>
        <h3 class="section-heading">Post-Exit Tracking</h3>
        <div class="inset-group">
          <div class="inset-row"><span class="row-label">Status</span><span class="row-value">${esc(pe.status || "complete")}</span></div>
          ${pe.sameDay && pe.sameDay.outcome ? `<div class="inset-row"><span class="row-label">Same Day</span><span class="row-value">${esc(pe.sameDay.outcome)}${pe.sameDay.untouchedR != null ? ` (${fmtR(pe.sameDay.untouchedR)})` : ""}</span></div>` : ""}
        </div>
      </div>` : ""}

      <div>
        <h3 class="section-heading">Discipline</h3>
        <div class="inset-group">
          <div class="inset-row">
            <span class="row-label">${esc(psy.verdict || "Unclassified")}</span>
            <span class="row-value num">${psy.tooShort ? "Quick" : `${psy.disciplineScore ?? "—"} / 100`}</span>
          </div>
          ${psy.narrative ? `<div class="inset-row"><span class="body-sm muted">${esc(psy.narrative)}</span></div>` : ""}
        </div>
      </div>

      <div>
        <h3 class="section-heading">Notes</h3>
        <div class="inset-group">
          <div class="inset-row stack">
            <textarea id="sheetNotesInput" class="notes-textarea" placeholder="Add a note…">${esc(trade.userNotes || "")}</textarea>
            <div class="sheet-actions-row">
              <div style="display:flex;gap:8px;">
                <button class="pill-btn" id="sheetStarBtn" type="button">${trade.starred ? "★ Starred" : "☆ Star"}</button>
                <button class="pill-btn primary" id="sheetSaveNotesBtn" type="button">Save</button>
              </div>
              <button class="pill-btn subtle" id="sheetDeleteBtn" type="button" style="color:var(--eb-loss);">Delete</button>
            </div>
          </div>
        </div>
      </div>
    `;

    $("sheetContent").innerHTML = sheetHtml;
    const backdrop = $("sheetBackdrop");
    const sheet = $("tradeSheet");
    backdrop.classList.remove("hidden");
    sheet.classList.remove("hidden");
    requestAnimationFrame(() => {
      backdrop.classList.add("open");
      sheet.classList.add("open");
    });

    const scrubber = $("replayScrubber");
    const playBtn = $("replayPlayBtn");
    if (scrubber) {
      scrubber.addEventListener("input", () => {
        const out = renderReplaySvg(trade, Number(scrubber.value));
        $("replaySvgHost").innerHTML = out.svg;
        $("replayTimeLabel").textContent = fmtTimeSec(out.currentPt && out.currentPt.tsMs, false);
      });
    }
    if (playBtn && scrubber) {
      playBtn.addEventListener("click", () => {
        if (replayTimer) {
          stopReplay();
          return;
        }
        const max = Number(scrubber.max) || 0;
        if (max <= 0) return;
        let cur = Number(scrubber.value) >= max ? 0 : Number(scrubber.value);
        playBtn.textContent = "Pause";
        replayTimer = setInterval(() => {
          cur += 1;
          if (cur > max) {
            stopReplay();
            return;
          }
          scrubber.value = String(cur);
          const out = renderReplaySvg(trade, cur);
          $("replaySvgHost").innerHTML = out.svg;
          $("replayTimeLabel").textContent = fmtTimeSec(out.currentPt && out.currentPt.tsMs, false);
        }, 160);
      });
    }

    $("sheetSaveNotesBtn")?.addEventListener("click", () => updateTradeMeta(trade.id, { userNotes: $("sheetNotesInput").value }));
    $("sheetStarBtn")?.addEventListener("click", () => updateTradeMeta(trade.id, { starred: !trade.starred }));
    $("sheetDeleteBtn")?.addEventListener("click", () => deleteTrade(trade.id));
  }

  function stopReplay() {
    if (replayTimer) {
      clearInterval(replayTimer);
      replayTimer = null;
    }
    const btn = $("replayPlayBtn");
    if (btn) btn.textContent = "Play";
  }

  function closeTradeSheet() {
    stopReplay();
    openSheetTradeId = null;
    const backdrop = $("sheetBackdrop");
    const sheet = $("tradeSheet");
    if (!backdrop || !sheet) return;
    backdrop.classList.remove("open");
    sheet.classList.remove("open");
    setTimeout(() => {
      if (!openSheetTradeId) {
        backdrop.classList.add("hidden");
        sheet.classList.add("hidden");
      }
    }, 300);
  }

  // ─── ACTIONS, EXPORTS & CMD+K ──────────────────────────────────────────────

  function sendMsg(msg) {
    return new Promise((resolve) => {
      if (!hasRuntime) {
        resolve({ ok: false });
        return;
      }
      try {
        api.runtime.sendMessage(msg, (res) => {
          const err = api.runtime.lastError;
          if (err) {
            resolve({ ok: false, error: err.message || "runtime_error" });
            return;
          }
          resolve(res || { ok: false });
        });
      } catch {
        resolve({ ok: false });
      }
    });
  }

  async function updateTradeMeta(id, patch) {
    if (hasRuntime) {
      await sendMsg({ type: "EB_UPDATE_TRADE_META", id, patch });
    } else {
      const t = appState.trades.find((x) => x.id === id);
      if (t) Object.assign(t, patch);
    }
    renderAll();
    if (openSheetTradeId === id) openTradeSheet(id);
  }

  async function deleteTrade(id) {
    const existing = appState.trades.find((t) => t.id === id);
    if (!existing) return;
    lastDeletedTrade = existing;
    closeTradeSheet();
    if (hasRuntime) {
      await sendMsg({ type: "EB_DELETE_TRADE", id });
    } else {
      appState.trades = appState.trades.filter((t) => t.id !== id);
    }
    renderAll();
    showUndoToast(`Deleted ${existing.instrument}`);
  }

  function showUndoToast(text) {
    const toast = $("undoToast");
    if (!toast) return;
    $("undoToastText").textContent = text;
    toast.classList.remove("hidden");
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = setTimeout(() => toast.classList.add("hidden"), 6000);
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportCsv() {
    closeAllPopovers();
    const rows = getFilteredTrades();
    const header = ["Date (NY)", "Entry Time (NY)", "Exit Time (NY)", "Symbol", "Direction", "Qty", "Entry", "Exit", "Net P&L", "Fees", "R", "Discipline", "Verdict"];
    const lines = [header.join(",")].concat(
      rows.map((t) => {
        const entryMs = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt;
        const exitMs = (t.captureSource && t.captureSource.exitTimeMs) || t.createdAt;
        const entryNy = t.entryTime || (Number.isFinite(entryMs) ? fmtTimeSec(entryMs, false).replace(/ NY$/, "") : "");
        const exitNy = t.exitTime || (Number.isFinite(exitMs) ? fmtTimeSec(exitMs, false).replace(/ NY$/, "") : "");
        return [
          t.date || (Number.isFinite(entryMs) ? nyDateKey(entryMs) : ""),
          entryNy,
          exitNy,
          t.instrument || "",
          t.direction || "",
          t.quantity || "",
          t.entryPrice ?? "",
          t.exitPrice ?? "",
          t.pnl ?? "",
          t.fees ?? "",
          t.rr ?? "",
          (t.psychology && t.psychology.disciplineScore) ?? "",
          `"${String((t.psychology && t.psychology.verdict) || "").replace(/"/g, '""')}"`,
        ].join(",");
      })
    );
    downloadFile(`edgebook-trades-${nyDateKey(Date.now())}.csv`, lines.join("\n"), "text/csv");
  }

  function exportJson() {
    closeAllPopovers();
    downloadFile(`edgebook-trades-${nyDateKey(Date.now())}.json`, JSON.stringify(getFilteredTrades(), null, 2), "application/json");
  }

  function openPalette() {
    closeAllPopovers();
    $("paletteBackdrop").classList.remove("hidden");
    $("commandPalette").classList.remove("hidden");
    const inp = $("paletteInput");
    inp.value = "";
    renderPaletteItems("");
    inp.focus();
  }

  function closePalette() {
    $("paletteBackdrop").classList.add("hidden");
    $("commandPalette").classList.add("hidden");
  }

  function renderPaletteItems(q) {
    const ql = (q || "").toLowerCase().trim();
    const cmds = [
      { label: "Live", hint: "Tab", run: () => switchTab("live") },
      { label: "Journal", hint: "Tab", run: () => switchTab("journal") },
      { label: "Insights · Performance", hint: "Tab", run: () => { switchTab("insights"); switchInsightsSub("performance"); } },
      { label: "Insights · Behaviour", hint: "Tab", run: () => { switchTab("insights"); switchInsightsSub("behaviour"); } },
      { label: "Insights · Time", hint: "Tab", run: () => { switchTab("insights"); switchInsightsSub("time"); } },
      { label: "Toggle Theme", hint: "Theme", run: () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark") },
      { label: "Export CSV", hint: "Export", run: exportCsv },
      { label: "Export JSON", hint: "Export", run: exportJson },
    ];
    const tradeMatches = (appState.trades || [])
      .filter((t) => !ql || `${t.instrument} ${t.direction} ${t.date}`.toLowerCase().includes(ql))
      .slice(0, 6)
      .map((t) => ({
        label: `${t.instrument} ${t.direction} (${fmtMoney(t.pnl, true)})`,
        hint: t.date || "Trade",
        run: () => {
          switchTab("journal");
          openTradeSheet(t.id);
        },
      }));

    const items = cmds.filter((c) => !ql || c.label.toLowerCase().includes(ql)).concat(tradeMatches);
    const list = $("paletteList");
    list.innerHTML = items
      .map((it, idx) => `<button class="palette-item" data-pidx="${idx}" type="button"><span>${esc(it.label)}</span><span class="label-xs">${esc(it.hint)}</span></button>`)
      .join("");
    list.querySelectorAll(".palette-item").forEach((btn, idx) => {
      btn.addEventListener("click", () => {
        closePalette();
        items[idx].run();
      });
    });
  }

  // ─── MASTER RENDER & PORT CONNECTION ───────────────────────────────────────

  function renderAll() {
    renderTopRailStatus();
    renderLive();
    renderJournal();
    if (activeTab === "insights") renderInsights();
    if ($("debugSection") && !$("debugSection").classList.contains("hidden")) {
      $("debugOutput").textContent = JSON.stringify((appState.eventTrace || []).slice(-60), null, 2);
    }
  }

  function applyState(nextState) {
    if (!nextState || typeof nextState !== "object") return;
    appState = Object.assign({}, appState, nextState);
    renderAll();
  }

  function connectBackground() {
    if (window.__EB_PREVIEW_STATE__) {
      applyState(window.__EB_PREVIEW_STATE__);
      return;
    }
    if (!hasRuntime) {
      renderAll();
      return;
    }
    try {
      const port = api.runtime.connect({ name: "eb-dashboard-port" });
      port.onMessage.addListener((msg) => {
        if (!msg) return;
        if (msg.type === "STATE_UPDATE" && msg.state) {
          applyState(msg.state);
        } else if (msg.type === "LIVE_TICK" && Array.isArray(msg.openTrades)) {
          appState.openTrades = msg.openTrades;
          renderTopRailStatus();
          if (activeTab === "live") renderLive();
        }
      });
      port.onDisconnect.addListener(() => {
        setTimeout(connectBackground, 1500);
      });
    } catch {
      sendMsg({ type: "EB_GET_DASHBOARD_STATE" }).then(applyState);
    }
  }

  // ─── EVENT WIRING ──────────────────────────────────────────────────────────

  function initEvents() {
    document.querySelectorAll(".rail-tab").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    window.addEventListener("resize", positionSegmentedThumb);

    // Status chip click (reinject or open chart when disconnected)
    $("statusChip")?.addEventListener("click", (e) => {
      const act = e.currentTarget.dataset.actionType;
      if (act === "none") return;
      if (act === "reinject") {
        sendMsg({ type: "EB_REINJECT_TRADING_TABS" }).then((r) => r && r.state && applyState(r.state));
      } else {
        const tvChartUrl = ["https:/", "www.tradingview.com", "chart", ""].join("/");
        sendMsg({ type: "EB_OPEN_URL", url: tvChartUrl });
      }
    });

    $("syncBadge")?.addEventListener("click", () => {
      const connected = Boolean(appState.hasAuthToken) && !Boolean(appState.authExpired);
      if (!connected) sendMsg({ type: "EB_START_LOGIN" });
      else if ((appState.pendingSyncCount || 0) > 0) sendMsg({ type: "EB_SYNC_NOW" });
      else sendMsg({ type: "EB_OPEN_WEB_JOURNAL" });
    });

    $("themeToggleBtn")?.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "dark" ? "light" : "dark");
    });

    $("cmdKBtn")?.addEventListener("click", openPalette);
    $("paletteBackdrop")?.addEventListener("click", closePalette);
    $("paletteInput")?.addEventListener("input", (e) => renderPaletteItems(e.target.value));

    // Popovers
    $("gearMenuBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover("gearMenu", "gearMenuBtn");
    });
    $("filterToggleBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover("filterPopover", "filterToggleBtn");
    });
    $("moreMenuBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover("moreMenu", "moreMenuBtn");
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".popover-anchor")) closeAllPopovers();
    });

    // Journal Sub-Rail pills
    document.querySelectorAll("#journalSubRail .sub-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        filters.quick = btn.dataset.jfilter || "all";
        document.querySelectorAll("#journalSubRail .sub-pill").forEach((b) => b.classList.toggle("active", b === btn));
        renderJournal();
      });
    });

    // Insights Sub-Rail pills
    document.querySelectorAll("#insightsSubRail .sub-pill").forEach((btn) => {
      btn.addEventListener("click", () => switchInsightsSub(btn.dataset.isub));
    });

    // Filter Popover controls
    $("journalSearch")?.addEventListener("input", (e) => { filters.search = e.target.value; renderJournal(); });
    $("platformFilter")?.addEventListener("change", (e) => { filters.platform = e.target.value; renderJournal(); });
    $("symbolFilter")?.addEventListener("change", (e) => { filters.symbol = e.target.value; renderJournal(); });
    $("dateFilter")?.addEventListener("change", (e) => { filters.date = e.target.value; renderJournal(); });
    $("tagFilter")?.addEventListener("change", (e) => { filters.tag = e.target.value; renderJournal(); });
    $("sortSelect")?.addEventListener("change", (e) => { filters.sort = e.target.value; renderJournal(); });
    $("resetFiltersBtn")?.addEventListener("click", () => {
      filters.platform = "all";
      filters.symbol = "all";
      filters.date = "all";
      filters.tag = "all";
      filters.search = "";
      filters.sort = "newest";
      if ($("journalSearch")) $("journalSearch").value = "";
      if ($("platformFilter")) $("platformFilter").value = "all";
      if ($("symbolFilter")) $("symbolFilter").value = "all";
      if ($("dateFilter")) $("dateFilter").value = "all";
      if ($("tagFilter")) $("tagFilter").value = "all";
      if ($("sortSelect")) $("sortSelect").value = "newest";
      renderJournal();
    });

    $("exportCsvBtn")?.addEventListener("click", exportCsv);
    $("exportJsonBtn")?.addEventListener("click", exportJson);

    $("tradesList")?.addEventListener("click", (e) => {
      const row = e.target.closest("[data-open-trade]");
      if (row) openTradeSheet(row.dataset.openTrade);
    });

    $("sheetBackdrop")?.addEventListener("click", closeTradeSheet);
    $("sheetDragHandle")?.addEventListener("click", closeTradeSheet);

    $("undoDeleteBtn")?.addEventListener("click", async () => {
      if (!lastDeletedTrade) return;
      const entry = lastDeletedTrade;
      lastDeletedTrade = null;
      $("undoToast").classList.add("hidden");
      if (hasRuntime) await sendMsg({ type: "EB_RESTORE_TRADE", entry });
      else appState.trades.unshift(entry);
      renderAll();
    });

    // Diagnostics inside Gear Menu
    $("debugToggle")?.addEventListener("change", (e) => {
      $("debugSection").classList.toggle("hidden", !e.target.checked);
      sendMsg({ type: "EB_TOGGLE_DEBUG", enabled: e.target.checked });
      renderAll();
    });
    $("dumpEventsBtn")?.addEventListener("click", async () => {
      closeAllPopovers();
      const res = await sendMsg({ type: "EB_DUMP_EVENT_TRACE" });
      downloadFile("edgebook-events-200.json", JSON.stringify(res, null, 2), "application/json");
    });
    $("dumpFramesBtn")?.addEventListener("click", async () => {
      closeAllPopovers();
      const res = await sendMsg({ type: "EB_DUMP_SANITIZED_FRAMES" });
      downloadFile("edgebook-sanitized-frames.json", JSON.stringify(res, null, 2), "application/json");
    });
    $("openWebBtn")?.addEventListener("click", () => {
      closeAllPopovers();
      sendMsg({ type: "EB_OPEN_WEB_JOURNAL" });
    });
    $("clearDebugBtn")?.addEventListener("click", () => sendMsg({ type: "EB_CLEAR_DEBUG" }).then(() => renderAll()));

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
      } else if (e.key === "Escape") {
        closeAllPopovers();
        if (!$("commandPalette").classList.contains("hidden")) closePalette();
        else if (openSheetTradeId) closeTradeSheet();
      }
    });

    window.__EB_DASH__ = {
      applyState,
      switchTab,
      switchInsightsSub,
      openTradeSheet,
      closeTradeSheet,
      applyTheme,
      renderLive,
    };
  }

  initTheme();
  initEvents();
  syncSubRailVisibility();
  requestAnimationFrame(positionSegmentedThumb);
  connectBackground();

  const params = new URLSearchParams(location.search);
  const qTab = params.get("tab");
  if (qTab) switchTab(qTab);
  const qSub = params.get("sub");
  if (qSub && qTab === "insights") switchInsightsSub(qSub);
  const qSheet = params.get("sheet");
  if (qSheet) setTimeout(() => openTradeSheet(qSheet), 80);
})();
