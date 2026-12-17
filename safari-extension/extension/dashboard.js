/* EdgeBook Silent Journal — Apple-Premium Dashboard Controller
 * Connects to MV3 background via long-lived port (eb-dashboard-port) for <500ms live ticks,
 * implements flicker-free fixed-width tabular digit roller, slim SL-to-TP / No-TP R-scale bar,
 * inset grouped detail sheet with smart-scaled Replay chart, Insights charts, Cmd+K palette,
 * CSV/JSON export, Undo delete, and dark/light theme switching.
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
    debugEnabled: false,
    debugEntries: [],
    eventTrace: [],
    rawFramesCount: 0,
    connectionDoctor: null,
  };

  let activeTab = "live";
  let openSheetTradeId = null;
  let replayTimer = null;
  let lastDeletedTrade = null;
  let undoTimer = null;
  const rollerPrevVals = new Map();
  const filters = {
    platform: "all",
    outcome: "all",
    starred: false,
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

  function fmtTimeSec(tsMs, withMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs)) return "—";
    const p = getNyParts(tsMs);
    if (withMs) {
      return `${p.hour}:${p.minute}:${p.second}.${p.ms} NY`;
    }
    return `${p.hour}:${p.minute}:${p.second} NY`;
  }

  function fmtDateTime(tsMs) {
    if (typeof tsMs !== "number" || !Number.isFinite(tsMs)) return "—";
    return `${nyShortDateFmt.format(new Date(tsMs))} · ${fmtTimeSec(tsMs, false)}`;
  }

  function humanBand(band) {
    if (band === "AT_BREAK_EVEN") return "At Break-Even";
    if (band === "IN_PROFIT") return "In Profit";
    if (band === "BEYOND_ENTRY") return "Beyond Entry";
    return band || "—";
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
      if (largeJump) {
        el.classList.remove("crossfade");
        void el.offsetWidth;
        el.classList.add("crossfade");
      }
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

  // ─── THEME & SEGMENTED NAV ─────────────────────────────────────────────────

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

  function positionSegmentedThumb() {
    const nav = $("segmentedNav");
    const thumb = $("segmentedThumb");
    const activeBtn = nav && nav.querySelector(".seg-btn.active");
    if (!nav || !thumb || !activeBtn) return;
    thumb.style.width = `${activeBtn.offsetWidth}px`;
    thumb.style.transform = `translateX(${activeBtn.offsetLeft - 3}px)`;
  }

  function switchTab(tab) {
    if (!["live", "journal", "insights"].includes(tab)) return;
    activeTab = tab;
    const titles = { live: "Live", journal: "Journal", insights: "Insights" };
    if ($("pageLargeTitle")) $("pageLargeTitle").textContent = titles[tab];
    document.querySelectorAll(".seg-btn").forEach((b) => {
      const isAct = b.dataset.tab === tab;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-selected", isAct ? "true" : "false");
    });
    ["live", "journal", "insights"].forEach((t) => {
      const panel = $(`panel-${t}`);
      if (panel) panel.classList.toggle("hidden", t !== tab);
    });
    positionSegmentedThumb();
    if (tab === "insights") renderInsights();
    if (tab === "journal") renderJournal();
    if (tab === "live") renderLive();
  }

  // ─── CONNECTION DOCTOR & HEADER KPIs ───────────────────────────────────────

  function renderHeaderAndDoctor() {
    const trades = appState.trades || [];
    const openTrades = appState.openTrades || [];

    const totalPnl = trades.reduce((acc, t) => acc + (typeof t.pnl === "number" ? t.pnl : 0), 0);
    const scored = trades.filter((t) => t.psychology && typeof t.psychology.disciplineScore === "number");
    const avgScore = scored.length
      ? Math.round(scored.reduce((a, t) => a + t.psychology.disciplineScore, 0) / scored.length)
      : null;

    $("kpiCount").textContent = String(trades.length);
    const kpiPnl = $("kpiPnl");
    kpiPnl.textContent = fmtMoney(totalPnl, true);
    kpiPnl.className = `num ${totalPnl > 0.01 ? "pos" : totalPnl < -0.01 ? "neg" : ""}`;
    $("kpiScore").textContent = avgScore != null ? `${avgScore}` : "—";
    $("kpiOpen").textContent = String(openTrades.length);

    // Live indicator dot + island pill
    const segDot = $("segLiveDot");
    if (segDot) segDot.classList.toggle("hidden", openTrades.length === 0);
    const island = $("islandPill");
    if (island) {
      if (openTrades.length > 0 && activeTab !== "live") {
        const t = openTrades[0];
        const pnl = (t.live && t.live.totalOpenNet) ?? 0;
        $("islandSym").textContent = t.symbol || "OPEN";
        const pnlEl = $("islandPnl");
        pnlEl.textContent = fmtMoney(pnl, true);
        pnlEl.className = `island-pnl num ${pnl >= 0 ? "pos" : "neg"}`;
        island.classList.remove("hidden");
      } else {
        island.classList.add("hidden");
      }
    }

    // Calm Sync Chip + One-Login Drive Banner
    const syncChip = $("syncBadge");
    const syncText = $("syncChipText");
    const driveBanner = $("driveConnectBanner");
    const driveBannerText = $("driveConnectText");
    const driveConnected = Boolean(appState.hasAuthToken) && !Boolean(appState.authExpired);
    const pendingCount = Number(appState.pendingSyncCount || 0);
    const userEmail = appState.authUser && appState.authUser.email ? appState.authUser.email : "";

    if (syncChip && syncText) {
      syncChip.classList.remove("synced", "needs-auth", "syncing");
      if (driveConnected) {
        if (pendingCount === 0) {
          syncText.textContent = "Drive Synced";
          syncChip.classList.add("synced");
          syncChip.title = userEmail
            ? `Synced to Google Drive (${userEmail}) — click to open EdgeBook Journal`
            : "Synced to Google Drive — click to open EdgeBook Journal";
        } else {
          syncText.textContent = `Syncing ${pendingCount}…`;
          syncChip.classList.add("syncing");
          syncChip.title = `${pendingCount} trade(s) queued — click to sync to Google Drive now`;
        }
      } else {
        syncText.textContent = appState.authExpired ? "Reconnect Drive" : "Sign in to Drive";
        syncChip.classList.add("needs-auth");
        syncChip.title = "Sign in once to persist every trade live to Google Drive & EdgeBook Journal";
      }
    }
    if (driveBanner) {
      driveBanner.classList.toggle("hidden", driveConnected);
      if (!driveConnected && driveBannerText) {
        driveBannerText.textContent = appState.authExpired
          ? "Your EdgeBook Drive session expired. Sign in once to resume live Google Drive sync."
          : pendingCount > 0
            ? `${pendingCount} trade${pendingCount === 1 ? "" : "s"} saved safely on this device. Sign in once to back them up live to Google Drive and see them in EdgeBook Journal.`
            : "Sign in once to back up every trade live to your Google Drive and reflect it in EdgeBook Journal.";
      }
    }

    // Connection Doctor
    const doc = appState.connectionDoctor;
    const dot = $("dashDoctorDot");
    const head = $("dashDoctorHeadline");
    const badge = $("dashDoctorBadge");
    const fix = $("dashDoctorFix");
    const actionsWrap = $("dashDoctorActions");
    const actionBtn = $("dashDoctorActionBtn");
    const siteBanner = $("siteAccessBanner");

    if (doc) {
      const st = doc.state || doc.status;
      const tone = st === "green" ? "green" : st === "amber" ? "amber" : "red";
      if (dot) dot.className = `doctor-dot ${tone}`;
      if (head) head.textContent = doc.headline || "Connected";
      if (badge) {
        badge.className = `status-pill ${tone}`;
        badge.textContent = tone === "green" ? "Live" : tone === "amber" ? "Standby" : "Action Needed";
      }
      if (fix) fix.textContent = doc.fix || doc.detail || "";
      if (siteBanner) siteBanner.classList.toggle("hidden", !doc.siteAccessLimited);
      const actLabel = (doc.action && doc.action.label) || doc.actionLabel;
      const actType = (doc.action && doc.action.type) || doc.actionType;
      if (actionsWrap && actionBtn) {
        if (actLabel && actType) {
          actionBtn.textContent = actLabel;
          actionBtn.dataset.actionType = actType;
          actionsWrap.classList.remove("hidden");
        } else {
          actionsWrap.classList.add("hidden");
        }
      }
    }

    if ($("framesCount")) $("framesCount").textContent = String(appState.rawFramesCount || 0);
    if ($("traceCount")) $("traceCount").textContent = String((appState.eventTrace || []).length);
    if ($("loadingSkeleton")) $("loadingSkeleton").classList.add("hidden");
  }

  // ─── LIVE TAB RENDERER ─────────────────────────────────────────────────────

  function renderLive() {
    const list = $("openPositionsList");
    const empty = $("liveEmptyState");
    if (!list || !empty) return;

    const openTrades = appState.openTrades || [];
    if (openTrades.length === 0) {
      list.innerHTML = "";
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");

    const existingIds = new Set(Array.from(list.children).map((c) => c.dataset.tradeId));
    const currentIds = new Set(openTrades.map((t) => t.id));

    // Remove closed cards
    for (const child of Array.from(list.children)) {
      if (!currentIds.has(child.dataset.tradeId)) child.remove();
    }

    for (const t of openTrades) {
      const live = t.live || {};
      const pnl = typeof live.totalOpenNet === "number" ? live.totalOpenNet : typeof live.unrealizedPnl === "number" ? live.unrealizedPnl : 0;
      const hasTp = Boolean(live.hasTp && t.currentTp != null && t.currentTp > 0);
      const sl = t.currentSl;
      const tp = hasTp ? t.currentTp : null;
      const entry = t.averageEntry;
      const mkt = live.price ?? t.lastMarketPrice ?? entry;
      const holdMs = t.entryTimeMs ? Math.max(0, Date.now() - t.entryTimeMs) : 0;
      const adjusting = t.adjusting || live.adjusting || null;

      // Calculate bar percentages: SL-to-TP when TP exists; R-scale (-1R to +3R) when No TP
      let entryPct = 25;
      let markerPct = 25;
      let leftLabel = sl != null ? `SL ${fmtPrice(sl)}` : "No SL";
      let rightLabel = hasTp ? `TP ${fmtPrice(tp)}` : "+3R";

      if (hasTp && sl != null && Math.abs(tp - sl) > 1e-6) {
        const span = tp - sl;
        entryPct = Math.max(4, Math.min(96, ((entry - sl) / span) * 100));
        markerPct = Math.max(0, Math.min(100, ((mkt - sl) / span) * 100));
      } else {
        // R-scale: -1R at 0%, 0R (Entry) at 25%, +3R at 100%
        const r = typeof live.liveR === "number" ? live.liveR : 0;
        entryPct = 25;
        markerPct = Math.max(0, Math.min(100, ((r + 1) / 4) * 100));
        leftLabel = sl != null ? `SL ${fmtPrice(sl)} (-1R)` : "-1R";
        rightLabel = "No TP · +3R scale";
      }

      const fillLeft = Math.min(entryPct, markerPct);
      const fillWidth = Math.abs(markerPct - entryPct);
      const fillTone = markerPct >= entryPct ? "pos" : "neg";

      let card = list.querySelector(`[data-trade-id="${CSS.escape(t.id)}"]`);
      if (!card) {
        card = document.createElement("article");
        card.className = "live-hero-card";
        card.dataset.tradeId = t.id;
        card.innerHTML = `
          <div class="live-top-meta">
            <div class="live-sym-row">
              <span class="live-symbol">${esc(t.symbol)}</span>
              <span class="dir-pill ${t.side === "short" ? "short" : "long"}">${t.side === "short" ? "Short" : "Long"} &middot; <span class="js-qty">${t.remainingQuantity}</span></span>
              <span class="status-pill">${t.platform === "vest" ? "Vest" : "TradingView"}</span>
            </div>
            <div class="js-adjusting-slot"></div>
          </div>

          <div class="live-pnl-stage">
            <div class="hero-pnl-roller js-roller" aria-live="polite"></div>
            <div class="hero-sub-metrics num">
              <span class="js-pts"></span>
              <span class="js-r"></span>
            </div>
          </div>

          <div class="range-section">
            <div class="range-labels num">
              <span class="js-left-label"></span>
              <span class="js-mid-label"></span>
              <span class="js-right-label"></span>
            </div>
            <div class="range-track">
              <div class="range-fill js-range-fill"></div>
              <div class="range-notch js-range-notch" title="Entry"></div>
              <div class="range-marker js-range-marker" title="Live price"></div>
            </div>
          </div>

          <div class="live-facts-grid">
            <div class="inset-group compact">
              <div class="inset-row"><span class="row-label">Avg Entry</span><span class="row-value num js-entry"></span></div>
              <div class="inset-row"><span class="row-label">Stop Loss</span><span class="row-value num js-sl"></span></div>
              <div class="inset-row"><span class="row-label">Take Profit</span><span class="row-value num js-tp"></span></div>
            </div>
            <div class="inset-group compact">
              <div class="inset-row"><span class="row-label">Initial Risk</span><span class="row-value num js-risk"></span></div>
              <div class="inset-row"><span class="row-label">MFE / MAE</span><span class="row-value num js-excursion"></span></div>
              <div class="inset-row"><span class="row-label">Hold Time</span><span class="row-value num js-hold"></span></div>
            </div>
          </div>

          <div class="js-live-timeline"></div>
        `;
        list.appendChild(card);
      }

      // Smooth in-place updates (zero DOM teardown -> smooth roller & gliding markers)
      card.querySelector(".js-qty").textContent = String(t.remainingQuantity ?? t.totalQuantity ?? 1);
      const adjSlot = card.querySelector(".js-adjusting-slot");
      if (adjusting && adjusting.kind) {
        adjSlot.innerHTML = `<span class="adjusting-pill">Adjusting ${esc(adjusting.kind)}… ${fmtPrice(adjusting.previewPrice)}</span>`;
      } else {
        adjSlot.innerHTML = `<span class="label-xs num">${fmtPrice(mkt)}</span>`;
      }

      updateDigitRoller(card.querySelector(".js-roller"), t.id, pnl);
      const ptsEl = card.querySelector(".js-pts");
      ptsEl.textContent = fmtPts(live.unrealizedPoints ?? 0);
      ptsEl.className = `js-pts ${(live.unrealizedPoints ?? 0) >= 0 ? "pos" : "neg"}`;
      const rEl = card.querySelector(".js-r");
      rEl.textContent = live.liveR != null ? fmtR(live.liveR) : "";

      card.querySelector(".js-left-label").textContent = leftLabel;
      card.querySelector(".js-mid-label").textContent = `Entry ${fmtPrice(entry)}`;
      card.querySelector(".js-right-label").textContent = rightLabel;

      const fillEl = card.querySelector(".js-range-fill");
      fillEl.className = `range-fill js-range-fill ${fillTone}`;
      fillEl.style.left = `${fillLeft}%`;
      fillEl.style.width = `${fillWidth}%`;
      card.querySelector(".js-range-notch").style.left = `${entryPct}%`;
      card.querySelector(".js-range-marker").style.left = `${markerPct}%`;

      card.querySelector(".js-entry").textContent = fmtPrice(entry);
      card.querySelector(".js-sl").textContent = sl != null ? fmtPrice(sl) : "None";
      card.querySelector(".js-tp").textContent = hasTp ? fmtPrice(tp) : "No TP";
      card.querySelector(".js-risk").textContent = t.initialRiskMoney != null ? fmtMoney(t.initialRiskMoney, false) : "—";
      card.querySelector(".js-excursion").textContent = `${fmtPts(live.mfePoints ?? 0)} / ${fmtPts(-(live.maePoints ?? 0))}`;
      card.querySelector(".js-hold").textContent = fmtDuration(holdMs);

      // Compact live timeline of committed management events
      const mods = t.slModifications || [];
      const parts = t.partials || [];
      const scales = t.scaleIns || [];
      const timelineWrap = card.querySelector(".js-live-timeline");
      const items = [];
      mods.forEach((m, idx) => {
        items.push({
          ts: m.commitTime || m.tsMs || 0,
          label: `SL Move ${idx + 1} · ${humanBand(m.positionBand)}`,
          val: `${fmtPrice(m.fromPrice ?? m.oldPrice)} → ${fmtPrice(m.toPrice ?? m.newPrice)}`,
        });
      });
      parts.forEach((p, idx) => {
        items.push({
          ts: p.tsMs || 0,
          label: `Partial ${p.partialNumber || idx + 1} (${p.qty} @ ${fmtPrice(p.price)})`,
          val: fmtMoney(p.pnl, true),
        });
      });
      scales.forEach((s, idx) => {
        items.push({
          ts: s.tsMs || 0,
          label: `Scale-In ${idx + 1} (+${s.qty} @ ${fmtPrice(s.price)})`,
          val: s.classification === "CONVICTION" ? "Conviction" : "Averaging",
        });
      });
      items.sort((a, b) => b.ts - a.ts);

      if (items.length > 0) {
        timelineWrap.innerHTML = `
          <h3 class="section-heading" style="margin-top:16px;">Live Management</h3>
          <div class="inset-group compact">
            ${items
              .slice(0, 6)
              .map(
                (it) => `<div class="inset-row"><span class="row-label">${esc(it.label)}</span><span class="row-value num">${esc(it.val)}</span></div>`
              )
              .join("")}
          </div>
        `;
      } else {
        timelineWrap.innerHTML = "";
      }
    }
  }

  // ─── JOURNAL TAB RENDERER ──────────────────────────────────────────────────

  function getFilteredTrades() {
    const now = Date.now();
    const list = (appState.trades || []).filter((t) => {
      if (!t) return false;
      if (filters.platform !== "all" && (t.brokerSource || (t.captureSource && t.captureSource.platform)) !== filters.platform) return false;
      if (filters.outcome !== "all" && t.outcome !== filters.outcome) return false;
      if (filters.starred && !t.starred) return false;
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

  function renderJournal() {
    populateFilterSelects();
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

    listEl.innerHTML = filtered
      .map((t) => {
        const pnl = typeof t.pnl === "number" ? t.pnl : 0;
        const pnlClass = pnl > 0.01 ? "pos" : pnl < -0.01 ? "neg" : "";
        const score = t.psychology && typeof t.psychology.disciplineScore === "number" ? t.psychology.disciplineScore : null;
        const tooShort = Boolean(t.psychology && t.psychology.tooShort);
        const verified = t.reconciliation && t.reconciliation.status === "verified";
        const holdMs = t.execution && t.execution.timing ? t.execution.timing.timeInTradeMs : null;
        const entryTs = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt;
        const slCount = (t.execution && t.execution.slModifications && t.execution.slModifications.length) || 0;
        const partCount = (t.execution && t.execution.partials && t.execution.partials.length) || 0;

        return `
          <button class="trade-row" data-open-trade="${esc(t.id)}" type="button">
            <div class="trade-row-left">
              <div class="trade-row-top">
                <span class="trade-sym">${esc(t.instrument || "TRADE")}</span>
                <span class="dir-pill ${t.direction === "short" ? "short" : "long"}">${t.direction === "short" ? "Short" : "Long"} ${t.quantity || 1}</span>
                ${verified ? `<span class="status-pill green">Verified</span>` : `<span class="status-pill">Estimated</span>`}
                ${tooShort ? `<span class="status-pill">Quick (&lt;15s)</span>` : score != null ? `<span class="status-pill ${score >= 75 ? "gold" : score >= 50 ? "amber" : "red"}">${score}/100</span>` : ""}
                ${t.starred ? `<span class="gold" aria-label="Starred">★</span>` : ""}
              </div>
              <div class="trade-meta num">
                ${fmtDateTime(entryTs)} &middot; ${fmtPrice(t.entryPrice)} → ${fmtPrice(t.exitPrice)} &middot; ${fmtDuration(holdMs)}${slCount ? ` &middot; ${slCount} SL` : ""}${partCount ? ` &middot; ${partCount} Partial${partCount > 1 ? "s" : ""}` : ""}
              </div>
            </div>
            <div class="trade-row-right">
              <div class="trade-pnl-col">
                <span class="trade-pnl-main num ${pnlClass}">${fmtMoney(pnl, true)}</span>
                <span class="label-xs num">${t.rr != null ? fmtR(t.rr) : (t.exitReason || "manual").toUpperCase()}</span>
              </div>
              <span class="trade-chevron" aria-hidden="true">›</span>
            </div>
          </button>
        `;
      })
      .join("");
  }

  // ─── REPLAY CHART (SMART SCALING + EDGE ARROWS + NON-COLLIDING ENTRY LABEL) ──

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

    const W = 720;
    const H = 210;
    const padL = 16;
    const padR = 94;
    const padT = 22;
    const padB = 24;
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
    const safeDenomT = Math.max(1, t1 - t0);
    const safeDenomP = Math.max(1e-6, maxP - minP);
    const xOf = (ts) => {
      const n = Number(ts);
      if (!Number.isFinite(n)) return padL;
      const ratio = Math.max(0, Math.min(1, (n - t0) / safeDenomT));
      return padL + ratio * plotW;
    };
    const yOf = (px) => {
      const n = Number(px);
      if (!Number.isFinite(n)) return padT + plotH / 2;
      const ratio = Math.max(0, Math.min(1, (n - minP) / safeDenomP));
      return padT + (1 - ratio) * plotH;
    };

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

    // Entry reference line + collision-free Entry pill on right gutter (never overlapped by price line!)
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

    // Event markers (SL moves, Partials, Scale-ins)
    const markers = [];
    (exec.slModifications || []).forEach((m) => {
      const mx = xOf(m.commitTime || m.tsMs || t0);
      const my = yOf(Number.isFinite(Number(m.marketPrice)) ? Number(m.marketPrice) : fallbackEntryPrice);
      markers.push(`<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4" fill="var(--eb-gold)" stroke="var(--eb-surface)" stroke-width="1.5"><title>SL → ${fmtPrice(m.toPrice ?? m.newPrice)}</title></circle>`);
    });
    (exec.partials || []).forEach((p) => {
      const mx = xOf(p.tsMs || t0);
      const my = yOf(Number.isFinite(Number(p.price)) ? Number(p.price) : fallbackEntryPrice);
      markers.push(`<circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="4.5" fill="var(--eb-accent)" stroke="var(--eb-surface)" stroke-width="1.5"><title>Partial ${p.partialNumber || ""} @ ${fmtPrice(p.price)}</title></circle>`);
    });

    const svg = `
      <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;" role="img" aria-label="Trade price path replay">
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

    return { svg, edgeBadges: edgeBadges.join(""), pathLen: path.length, currentPt: lastPt, t0, t1 };
  }

  // ─── DETAIL BOTTOM SHEET ───────────────────────────────────────────────────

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
    const pnl = typeof trade.pnl === "number" ? trade.pnl : 0;
    const pnlClass = pnl > 0.01 ? "pos" : pnl < -0.01 ? "neg" : "";
    const replay = renderReplaySvg(trade);

    const slMods = exec.slModifications || [];
    const partials = exec.partials || [];
    const scaleIns = exec.scaleIns || [];

    const sheetHtml = `
      <div class="sheet-header">
        <div class="sheet-header-left">
          <div class="trade-row-top">
            <h2 class="large-title" id="sheetTitle" style="font-size:24px;">${esc(trade.instrument || "Trade")}</h2>
            <span class="dir-pill ${trade.direction === "short" ? "short" : "long"}">${trade.direction === "short" ? "Short" : "Long"} &middot; ${trade.quantity || 1}</span>
            ${rec.status === "verified" ? `<span class="status-pill green">Verified</span>` : `<span class="status-pill">Estimated</span>`}
          </div>
          <span class="label-xs num">${fmtDateTime((trade.captureSource && trade.captureSource.entryTimeMs) || trade.createdAt)} &middot; ${(exec.exitReason || trade.exitReason || "MANUAL").toUpperCase()}</span>
        </div>
        <div class="sheet-header-right">
          <strong class="sheet-pnl num ${pnlClass}">${fmtMoney(pnl, true)}</strong>
          <span class="label-sm num">${res.rMultiple != null ? fmtR(res.rMultiple) : ""}${rp.plannedRR != null ? ` / Planned ${rp.plannedRR}R` : ""}</span>
        </div>
      </div>

      <!-- Replay Chart -->
      <div class="replay-box">
        <div class="replay-top">
          <span class="heading-md" style="font-size:14px;">Trade Replay</span>
          <div class="replay-edge-badges">${replay.edgeBadges || `<span class="label-xs num">MFE ${fmtPts(res.mfe && res.mfe.points)} · MAE ${fmtPts(res.mae && -res.mae.points)}</span>`}</div>
        </div>
        <div class="replay-svg-wrap" id="replaySvgHost">${replay.svg}</div>
        <div class="replay-controls">
          <button class="pill-btn subtle" id="replayPlayBtn" type="button">Play</button>
          <input type="range" id="replayScrubber" class="replay-scrubber" min="0" max="${Math.max(0, replay.pathLen - 1)}" value="${Math.max(0, replay.pathLen - 1)}" aria-label="Replay scrubber" />
          <span class="replay-time num" id="replayTimeLabel">${fmtTimeSec(replay.currentPt && replay.currentPt.tsMs, false)}</span>
        </div>
      </div>

      <!-- 1. Summary -->
      <div>
        <h3 class="section-heading">Summary</h3>
        <div class="inset-group">
          <div class="inset-row"><span class="row-label">Entry → Exit</span><span class="row-value num">${fmtPrice(trade.entryPrice)} → ${fmtPrice(trade.exitPrice)}</span></div>
          <div class="inset-row"><span class="row-label">Stop Loss / Take Profit</span><span class="row-value num">${rp.finalSl != null ? fmtPrice(rp.finalSl) : "None"} / ${rp.finalTp != null ? fmtPrice(rp.finalTp) : "No TP"}</span></div>
          <div class="inset-row"><span class="row-label">Gross P&amp;L / Fees</span><span class="row-value num">${fmtMoney(res.grossPnl ?? pnl, true)} / -${fmtMoney(trade.fees ?? 0, false)}</span></div>
          <div class="inset-row"><span class="row-label">MFE / MAE</span><span class="row-value num">${fmtPts(res.mfe && res.mfe.points)} (${fmtMoney(res.mfe && res.mfe.money, true)}) / ${fmtPts(res.mae && -res.mae.points)}</span></div>
        </div>
      </div>

      <!-- 2. Timing -->
      <div>
        <h3 class="section-heading">Timing</h3>
        <div class="inset-group">
          <div class="inset-row"><span class="row-label">Entry / Exit (NY)</span><span class="row-value num" title="${fmtTimeSec(trade.captureSource && trade.captureSource.entryTimeMs, true)} → ${fmtTimeSec(trade.captureSource && trade.captureSource.exitTimeMs, true)}">${fmtTimeSec(trade.captureSource && trade.captureSource.entryTimeMs, false)} → ${fmtTimeSec(trade.captureSource && trade.captureSource.exitTimeMs, false)}</span></div>
          <div class="inset-row"><span class="row-label">Total Hold Time</span><span class="row-value num">${fmtDuration(timing.timeInTradeMs)}</span></div>
          <div class="inset-row"><span class="row-label">Time in Profit / Drawdown</span><span class="row-value num">${fmtDuration(timing.timeInProfitMs)} / ${fmtDuration(timing.timeInDrawdownMs)}</span></div>
          <div class="inset-row"><span class="row-label">Time to 1st SL Move / 1st Partial</span><span class="row-value num">${fmtDuration(timing.timeToFirstSlMoveMs)} / ${fmtDuration(timing.timeToFirstPartialMs)}</span></div>
          <div class="inset-row"><span class="row-label">Time from MFE to Exit</span><span class="row-value num">${fmtDuration(timing.timeFromMfeToExitMs)}</span></div>
        </div>
      </div>

      <!-- 3. SL Management -->
      ${slMods.length > 0 ? `
      <div>
        <h3 class="section-heading">SL Management (${slMods.length})</h3>
        <div class="inset-group">
          ${slMods.map((m, i) => `
            <div class="inset-row stack">
              <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                <strong class="num" style="font-size:14px;">SL ${i + 1}: ${fmtPrice(m.fromPrice ?? m.oldPrice)} → ${fmtPrice(m.toPrice ?? m.newPrice)}</strong>
                <span class="status-pill ${m.widened ? "red" : m.positionBand === "IN_PROFIT" ? "green" : "gold"}">${humanBand(m.positionBand)}${m.positionBand === "IN_PROFIT" && m.lockedR != null ? ` (+${m.lockedR}R)` : ""}</span>
              </div>
              <div class="row-sub num">
                ${fmtTimeSec(m.commitTime || m.tsMs, false)}${m.timeGapSincePrevMs != null ? ` · +${fmtDuration(m.timeGapSincePrevMs)} since prev` : ` · +${fmtDuration(m.timeSinceEntryMs)} after entry`} · ${fmtPts(m.distanceSignedPoints ?? m.distancePoints)} (${fmtMoney(m.distanceDollars, false)} / ${m.distanceR != null ? m.distanceR + "R" : "—"})${m.progressTowardTpPct != null ? ` · ${m.progressTowardTpPct}% to TP` : m.rProgressAtMove != null ? ` · ${fmtR(m.rProgressAtMove)}` : ""}${m.rawStepCount > 1 ? ` · coalesced ${m.rawStepCount} steps (${fmtDuration(m.dragDuration)})` : ""}
              </div>
            </div>
          `).join("")}
        </div>
      </div>` : ""}

      <!-- 4. Partials & Scale-Ins -->
      ${partials.length > 0 || scaleIns.length > 0 ? `
      <div>
        <h3 class="section-heading">Partials &amp; Scale-Ins</h3>
        <div class="inset-group">
          ${partials.map((p, i) => `
            <div class="inset-row stack">
              <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                <strong class="num" style="font-size:14px;">Partial ${p.partialNumber || i + 1}: ${p.qty} @ ${fmtPrice(p.price)} (${fmtMoney(p.pnl, true)})</strong>
                <span class="status-pill ${p.classification === "PLANNED" ? "green" : p.classification === "FEAR" ? "red" : "blue"}">${esc(p.classification || "NEUTRAL")}</span>
              </div>
              <div class="row-sub">${esc(p.evidence || `${p.pctOfPositionClosed || 0}% closed at ${fmtR(p.rAtPartial)} · ${fmtDuration(p.timeSinceEntryMs)} after entry`)}${p.runnerComparison && p.runnerComparison.summary ? ` · ${esc(p.runnerComparison.summary)}` : ""}</div>
            </div>
          `).join("")}
          ${scaleIns.map((s, i) => `
            <div class="inset-row stack">
              <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">
                <strong class="num" style="font-size:14px;">Scale-In ${i + 1}: +${s.qty} @ ${fmtPrice(s.price)}</strong>
                <span class="status-pill ${s.classification === "CONVICTION" ? "green" : "red"}">${s.classification === "CONVICTION" ? "Conviction" : "Averaging Risk"}</span>
              </div>
              <div class="row-sub num">${fmtTimeSec(s.tsMs, false)} · ${fmtR(s.rAtScaleIn)} · New avg ${fmtPrice(s.newAverageEntry)}</div>
            </div>
          `).join("")}
        </div>
      </div>` : ""}

      <!-- 5. Psychology Verdict -->
      <div>
        <h3 class="section-heading">Psychology</h3>
        <div class="inset-group">
          <div class="inset-row">
            <span class="row-label">${esc(psy.verdict || "Unclassified")}</span>
            <span class="row-value num">${psy.tooShort ? "Quick Trade" : `${psy.disciplineScore ?? "—"} / 100`}</span>
          </div>
          ${psy.tooShort && Array.isArray(psy.factualItems) && psy.factualItems.length
            ? psy.factualItems.map((item) => `<div class="inset-row"><span class="body-sm muted">${esc(item)}</span></div>`).join("")
            : `<div class="inset-row stack"><p class="body-sm">${esc(psy.narrative || "No behavioral flags.")}</p></div>`
          }
        </div>
      </div>

      <!-- 6. Notes & Actions -->
      <div>
        <h3 class="section-heading">Notes &amp; Actions</h3>
        <div class="inset-group">
          <div class="inset-row stack">
            <textarea id="sheetNotesInput" class="notes-textarea" placeholder="Add your reflection or execution note…">${esc(trade.userNotes || "")}</textarea>
            <div class="sheet-actions-row">
              <div style="display:flex;gap:8px;">
                <button class="pill-btn" id="sheetStarBtn" type="button">${trade.starred ? "★ Starred" : "☆ Star"}</button>
                <button class="pill-btn primary" id="sheetSaveNotesBtn" type="button">Save Note</button>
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

    // Wire replay scrubber & play button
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

    // Wire Save Note, Star, Delete
    $("sheetSaveNotesBtn")?.addEventListener("click", () => {
      const userNotes = $("sheetNotesInput").value;
      updateTradeMeta(trade.id, { userNotes });
    });
    $("sheetStarBtn")?.addEventListener("click", () => {
      updateTradeMeta(trade.id, { starred: !trade.starred });
    });
    $("sheetDeleteBtn")?.addEventListener("click", () => {
      deleteTrade(trade.id);
    });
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
    }, 320);
  }

  // ─── INSIGHTS TAB RENDERER ─────────────────────────────────────────────────

  function renderInsights() {
    const trades = (appState.trades || []).slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    const scored = trades.filter((t) => t.psychology && typeof t.psychology.disciplineScore === "number");
    const avgScore = scored.length ? Math.round(scored.reduce((a, t) => a + t.psychology.disciplineScore, 0) / scored.length) : 0;

    // Activity Ring
    $("ringSubtitle").textContent = `${trades.length} trade${trades.length === 1 ? "" : "s"}`;
    $("ringScoreVal").textContent = scored.length ? String(avgScore) : "—";
    const ring = $("disciplineRingCircle");
    if (ring) {
      const circ = 2 * Math.PI * 48;
      ring.style.strokeDashoffset = String(circ * (1 - (scored.length ? avgScore / 100 : 0)));
    }

    const wins = trades.filter((t) => (t.pnl || 0) > 0.01).length;
    const winRate = trades.length ? Math.round((wins / trades.length) * 100) : null;
    const rs = trades.map((t) => t.rr).filter((v) => typeof v === "number" && Number.isFinite(v));
    const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
    const totalPnl = trades.reduce((a, t) => a + (t.pnl || 0), 0);
    const expectancy = trades.length ? totalPnl / trades.length : null;
    const totalFees = trades.reduce((a, t) => a + (t.fees || 0), 0);

    $("insWinRate").textContent = winRate != null ? `${winRate}%` : "—";
    $("insAvgR").textContent = avgR != null ? fmtR(avgR) : "—";
    $("insExpectancy").textContent = expectancy != null ? fmtMoney(expectancy, true) : "—";
    $("insTotalFees").textContent = fmtMoney(totalFees, false);

    // Equity Curve SVG
    const eqLabel = $("equityTotalLabel");
    eqLabel.textContent = fmtMoney(totalPnl, true);
    eqLabel.className = `label-sm num ${totalPnl >= 0 ? "pos" : "neg"}`;

    const eqHost = $("equityChartContainer");
    if (eqHost) {
      if (trades.length === 0) {
        eqHost.innerHTML = `<p class="body-sm muted" style="padding:32px 0;text-align:center;">Close a trade to plot your equity curve.</p>`;
      } else {
        let cum = 0;
        const pts = [{ x: 0, y: 0 }];
        trades.forEach((t, i) => {
          cum += t.pnl || 0;
          pts.push({ x: i + 1, y: cum });
        });
        const W = 520, H = 164, pad = 16;
        const minY = Math.min(0, ...pts.map((p) => p.y));
        const maxY = Math.max(0, ...pts.map((p) => p.y));
        const span = Math.max(maxY - minY, 10);
        const sx = (i) => pad + (i / Math.max(1, pts.length - 1)) * (W - pad * 2);
        const sy = (v) => pad + (1 - (v - minY) / span) * (H - pad * 2);
        const zeroY = sy(0);
        const poly = pts.map((p) => `${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
        const area = `${sx(0).toFixed(1)},${zeroY.toFixed(1)} ${poly} ${sx(pts.length - 1).toFixed(1)},${zeroY.toFixed(1)}`;
        const col = totalPnl >= 0 ? "var(--eb-profit)" : "var(--eb-loss)";
        eqHost.innerHTML = `
          <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
            <defs>
              <linearGradient id="ebEqGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="${col}" stop-opacity="0.28" />
                <stop offset="100%" stop-color="${col}" stop-opacity="0" />
              </linearGradient>
            </defs>
            <line x1="${pad}" y1="${zeroY.toFixed(1)}" x2="${W - pad}" y2="${zeroY.toFixed(1)}" stroke="var(--eb-line-strong)" stroke-dasharray="3 3" />
            <polygon points="${area}" fill="url(#ebEqGrad)" />
            <polyline class="equity-path" points="${poly}" fill="none" stroke="${col}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        `;
      }
    }

    // Daily P&L Bars
    const byDay = new Map();
    trades.forEach((t) => {
      const ts = (t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || Date.now();
      const key = t.date || nyDateKey(ts);
      byDay.set(key, (byDay.get(key) || 0) + (t.pnl || 0));
    });
    const days = Array.from(byDay.entries()).sort((a, b) => a[0].localeCompare(b[0])).slice(-14);
    const barsHost = $("dailyBarsContainer");
    if (barsHost) {
      if (days.length === 0) {
        barsHost.innerHTML = `<p class="body-sm muted" style="padding:20px 0;text-align:center;">No daily sessions yet.</p>`;
      } else {
        const W = 720, H = 120, pad = 18;
        const maxAbs = Math.max(10, ...days.map((d) => Math.abs(d[1])));
        const midY = H / 2;
        const bw = Math.min(34, (W - pad * 2) / days.length - 8);
        const step = (W - pad * 2) / days.length;
        const rects = days.map(([day, val], i) => {
          const h = Math.max(4, (Math.abs(val) / maxAbs) * (midY - pad));
          const x = pad + i * step + (step - bw) / 2;
          const y = val >= 0 ? midY - h : midY;
          const fill = val >= 0 ? "var(--eb-profit)" : "var(--eb-loss)";
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${fill}"><title>${day}: ${fmtMoney(val, true)}</title></rect>`;
        }).join("");
        barsHost.innerHTML = `
          <svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto;display:block;">
            <line x1="${pad}" y1="${midY}" x2="${W - pad}" y2="${midY}" stroke="var(--eb-line-strong)" />
            ${rects}
          </svg>
        `;
      }
    }

    // Behavioral Patterns Inset List
    const insightsGrid = $("insightCardsGrid");
    if (insightsGrid) {
      const patterns = [];
      const slWidened = trades.filter((t) => (t.tags || []).includes("HOPE_AND_HOLD")).length;
      const goodBe = trades.filter((t) => (t.tags || []).includes("DISCIPLINED_TRAIL")).length;
      const fearPartials = trades.filter((t) => (t.tags || []).includes("PROFIT_ANXIETY")).length;
      if (goodBe > 0) patterns.push({ title: "Disciplined Protection", desc: `${goodBe} trade${goodBe > 1 ? "s" : ""} trailed SL only after >=50% to TP or >=1R.` });
      if (slWidened > 0) patterns.push({ title: "Stop Widening Alert", desc: `${slWidened} trade${slWidened > 1 ? "s" : ""} widened the stop loss beyond initial risk.` });
      if (fearPartials > 0) patterns.push({ title: "Early Profit Taking", desc: `${fearPartials} trade${fearPartials > 1 ? "s" : ""} took fear-driven partials below 1R.` });
      if (patterns.length === 0) patterns.push({ title: "Building Baseline", desc: "Complete a few trades to surface behavioral patterns and discipline trends." });
      insightsGrid.innerHTML = patterns
        .map((p) => `<div class="inset-row stack"><strong style="font-size:14px;">${esc(p.title)}</strong><span class="row-sub">${esc(p.desc)}</span></div>`)
        .join("");
    }

    // 35-day Calendar Heatmap (New York dates)
    const heat = $("calendarHeatmap");
    if (heat) {
      const cells = [];
      const nowMs = Date.now();
      for (let i = 34; i >= 0; i--) {
        const ts = nowMs - i * 86400000;
        const p = getNyParts(ts);
        const key = `${p.year}-${p.month}-${p.day}`;
        const val = byDay.get(key) || 0;
        const cls = val > 50 ? "pos-2" : val > 0.01 ? "pos-1" : val < -50 ? "neg-2" : val < -0.01 ? "neg-1" : "";
        cells.push(`<div class="heat-cell ${cls}" title="${key} (NY): ${fmtMoney(val, true)}">${Number(p.day)}</div>`);
      }
      heat.innerHTML = cells.join("");
    }

    // Top Tags
    const tagCounts = new Map();
    trades.forEach((t) => (t.tags || []).forEach((tag) => tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1)));
    const topTags = Array.from(tagCounts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxTag = topTags.length ? topTags[0][1] : 1;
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
      : `<p class="body-sm muted">No tags recorded yet.</p>`;

    // Time of Day (New York session buckets)
    const buckets = { "Pre-Market": 0, "NY Open (9:30–11:30)": 0, "Midday": 0, "PM / Close": 0 };
    trades.forEach((t) => {
      const p = getNyParts((t.captureSource && t.captureSource.entryTimeMs) || t.createdAt || Date.now());
      const mins = Number(p.hour) * 60 + Number(p.minute);
      if (mins < 9 * 60 + 30) buckets["Pre-Market"] += t.pnl || 0;
      else if (mins < 11 * 60 + 30) buckets["NY Open (9:30–11:30)"] += t.pnl || 0;
      else if (mins < 14 * 60) buckets["Midday"] += t.pnl || 0;
      else buckets["PM / Close"] += t.pnl || 0;
    });
    const maxTod = Math.max(10, ...Object.values(buckets).map((v) => Math.abs(v)));
    $("todList").innerHTML = Object.entries(buckets)
      .map(
        ([label, val]) => `
        <div class="bar-item">
          <div class="bar-item-head"><span>${label}</span><span class="num ${val >= 0 ? "pos" : "neg"}">${fmtMoney(val, true)}</span></div>
          <div class="bar-track"><div class="bar-fill" style="width:${Math.round((Math.abs(val) / maxTod) * 100)}%;background:${val >= 0 ? "var(--eb-profit)" : "var(--eb-loss)"}"></div></div>
        </div>`
      )
      .join("");
  }

  // ─── ACTIONS & MESSAGING ───────────────────────────────────────────────────

  function sendMsg(msg) {
    return new Promise((resolve) => {
      if (!hasRuntime) {
        resolve({ ok: false });
        return;
      }
      try {
        api.runtime.sendMessage(msg, (res) => resolve(res || { ok: false }));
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
    downloadFile(
      `edgebook-trades-${nyDateKey(Date.now())}.json`,
      JSON.stringify(getFilteredTrades(), null, 2),
      "application/json"
    );
  }

  // ─── CMD+K PALETTE ─────────────────────────────────────────────────────────

  function openPalette() {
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
      { label: "Go to Live Tab", hint: "Tab", run: () => switchTab("live") },
      { label: "Go to Journal Tab", hint: "Tab", run: () => switchTab("journal") },
      { label: "Go to Insights Tab", hint: "Tab", run: () => switchTab("insights") },
      { label: "Toggle Dark / Light Theme", hint: "Theme", run: () => applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark") },
      { label: "Export Filtered Trades (CSV)", hint: "Export", run: exportCsv },
      { label: "Export Filtered Trades (JSON)", hint: "Export", run: exportJson },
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
    renderHeaderAndDoctor();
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
    if (!hasRuntime) return;
    try {
      const port = api.runtime.connect({ name: "eb-dashboard-port" });
      port.onMessage.addListener((msg) => {
        if (!msg) return;
        if (msg.type === "STATE_UPDATE" && msg.state) {
          applyState(msg.state);
        } else if (msg.type === "LIVE_TICK" && Array.isArray(msg.openTrades)) {
          appState.openTrades = msg.openTrades;
          renderHeaderAndDoctor();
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
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });
    window.addEventListener("resize", positionSegmentedThumb);

    $("islandPill")?.addEventListener("click", () => switchTab("live"));
    $("themeToggleBtn")?.addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme");
      applyTheme(cur === "dark" ? "light" : "dark");
    });
    $("syncBadge")?.addEventListener("click", () => {
      const connected = Boolean(appState.hasAuthToken) && !Boolean(appState.authExpired);
      if (!connected) {
        sendMsg({ type: "EB_START_LOGIN" });
      } else if ((appState.pendingSyncCount || 0) > 0) {
        sendMsg({ type: "EB_SYNC_NOW" });
      } else {
        sendMsg({ type: "EB_OPEN_WEB_JOURNAL" });
      }
    });
    $("dashSignInDriveBtn")?.addEventListener("click", () => sendMsg({ type: "EB_START_LOGIN" }));
    $("cmdKBtn")?.addEventListener("click", openPalette);
    $("paletteBackdrop")?.addEventListener("click", closePalette);
    $("paletteInput")?.addEventListener("input", (e) => renderPaletteItems(e.target.value));

    $("sheetBackdrop")?.addEventListener("click", closeTradeSheet);
    $("sheetDragHandle")?.addEventListener("click", closeTradeSheet);

    $("tradesList")?.addEventListener("click", (e) => {
      const row = e.target.closest("[data-open-trade]");
      if (row) openTradeSheet(row.dataset.openTrade);
    });

    $("journalSearch")?.addEventListener("input", (e) => {
      filters.search = e.target.value;
      renderJournal();
    });
    $("sortSelect")?.addEventListener("change", (e) => {
      filters.sort = e.target.value;
      renderJournal();
    });
    $("symbolFilter")?.addEventListener("change", (e) => {
      filters.symbol = e.target.value;
      renderJournal();
    });
    $("dateFilter")?.addEventListener("change", (e) => {
      filters.date = e.target.value;
      renderJournal();
    });
    $("tagFilter")?.addEventListener("change", (e) => {
      filters.tag = e.target.value;
      renderJournal();
    });

    $("filterChips")?.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      const ft = chip.dataset.filterType;
      const val = chip.dataset.value;
      if (ft === "platform") {
        filters.platform = val;
        document.querySelectorAll('.chip[data-filter-type="platform"]').forEach((c) => c.classList.toggle("active", c.dataset.value === val));
      } else if (ft === "outcome") {
        filters.outcome = filters.outcome === val ? "all" : val;
        document.querySelectorAll('.chip[data-filter-type="outcome"]').forEach((c) => c.classList.toggle("active", filters.outcome === c.dataset.value));
      } else if (ft === "starred") {
        filters.starred = !filters.starred;
        chip.classList.toggle("active", filters.starred);
      }
      renderJournal();
    });

    $("exportCsvBtn")?.addEventListener("click", exportCsv);
    $("exportJsonBtn")?.addEventListener("click", exportJson);

    $("undoDeleteBtn")?.addEventListener("click", async () => {
      if (!lastDeletedTrade) return;
      const entry = lastDeletedTrade;
      lastDeletedTrade = null;
      $("undoToast").classList.add("hidden");
      if (hasRuntime) {
        await sendMsg({ type: "EB_RESTORE_TRADE", entry });
      } else {
        appState.trades.unshift(entry);
      }
      renderAll();
    });

    $("dashDoctorActionBtn")?.addEventListener("click", (e) => {
      const act = e.currentTarget.dataset.actionType;
      if (act === "reinject") sendMsg({ type: "EB_REINJECT_TRADING_TABS" }).then((r) => r && r.state && applyState(r.state));
      else if (act === "open_tradingview") sendMsg({ type: "EB_OPEN_URL", url: "https://www.tradingview.com/chart/" });
    });

    $("debugToggle")?.addEventListener("change", (e) => {
      $("debugSection").classList.toggle("hidden", !e.target.checked);
      sendMsg({ type: "EB_TOGGLE_DEBUG", enabled: e.target.checked });
      renderAll();
    });
    $("dumpEventsBtn")?.addEventListener("click", async () => {
      const res = await sendMsg({ type: "EB_DUMP_EVENT_TRACE" });
      downloadFile("edgebook-events-200.json", JSON.stringify(res, null, 2), "application/json");
    });
    $("dumpFramesBtn")?.addEventListener("click", async () => {
      const res = await sendMsg({ type: "EB_DUMP_SANITIZED_FRAMES" });
      downloadFile("edgebook-sanitized-frames.json", JSON.stringify(res, null, 2), "application/json");
    });
    $("clearDebugBtn")?.addEventListener("click", () => sendMsg({ type: "EB_CLEAR_DEBUG" }).then(() => renderAll()));

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
      } else if (e.key === "Escape") {
        if (!$("commandPalette").classList.contains("hidden")) closePalette();
        else if (openSheetTradeId) closeTradeSheet();
      }
    });

    // Expose hook for deterministic Safari animation/preview harness
    window.__EB_DASH__ = {
      applyState,
      switchTab,
      openTradeSheet,
      closeTradeSheet,
      applyTheme,
      renderLive,
    };
  }

  initTheme();
  initEvents();
  positionSegmentedThumb();
  connectBackground();

  // Handle URL query params (?tab=journal&sheet=trade_1) for preview harness
  const params = new URLSearchParams(location.search);
  const qTab = params.get("tab");
  if (qTab) switchTab(qTab);
  const qSheet = params.get("sheet");
  if (qSheet) setTimeout(() => openTradeSheet(qSheet), 80);
})();
