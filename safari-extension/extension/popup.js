/* EdgeBook Silent Trade Capture — Compact Toolbar Popup Controller.
 * Zero direct tab messaging: reads state from chrome.storage.session/local snapshot first
 * and syncs with the MV3 service worker via checked-lastError messaging + backoff retry.
 */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  const STORAGE_KEY_UI_SNAPSHOT = "eb_ui_snapshot_v1";

  let lastState = {
    openTrades: [],
    trades: [],
    connectionDoctor: null,
  };

  function readLastError() {
    try {
      return api && api.runtime && api.runtime.lastError
        ? api.runtime.lastError.message || String(api.runtime.lastError)
        : null;
    } catch {
      return null;
    }
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtMoney(n) {
    if (n == null || !Number.isFinite(Number(n))) return "$0.00";
    const v = Number(n);
    const sign = v > 0 ? "+" : v < 0 ? "-" : "";
    return `${sign}$${Math.abs(v).toFixed(2)}`;
  }

  function sendMessageWithRetry(msg, attempt) {
    if (window.__EB_POPUP_SIM__ && typeof window.__EB_POPUP_SIM__.sendMessage === "function") {
      return Promise.resolve(window.__EB_POPUP_SIM__.sendMessage(msg));
    }
    const tryNum = attempt || 0;
    return new Promise((resolve) => {
      if (!api || !api.runtime || typeof api.runtime.sendMessage !== "function") {
        resolve({ ok: false, error: "runtime_unavailable" });
        return;
      }
      try {
        api.runtime.sendMessage(msg, (res) => {
          const err = readLastError();
          if (err) {
            if (tryNum < 3 && /Receiving end does not exist|message port closed/i.test(err)) {
              const delay = 150 * Math.pow(2, tryNum);
              setTimeout(() => {
                sendMessageWithRetry(msg, tryNum + 1).then(resolve);
              }, delay);
              return;
            }
            resolve({ ok: false, error: err });
            return;
          }
          resolve(res || { ok: false });
        });
      } catch (e) {
        resolve({ ok: false, error: String(e) });
      }
    });
  }

  function readStorageSnapshot() {
    if (!api || !api.storage) return Promise.resolve(null);
    const readArea = (area) =>
      new Promise((resolve) => {
        if (!area || typeof area.get !== "function") {
          resolve(null);
          return;
        }
        try {
          area.get([STORAGE_KEY_UI_SNAPSHOT], (res) => {
            void readLastError();
            resolve(res && res[STORAGE_KEY_UI_SNAPSHOT] ? res[STORAGE_KEY_UI_SNAPSHOT] : null);
          });
        } catch {
          resolve(null);
        }
      });

    return readArea(api.storage.session).then((sess) => {
      if (sess) return sess;
      return readArea(api.storage.local);
    });
  }

  function renderDoctor(doctor) {
    const banner = document.getElementById("siteAccessBanner");
    const bannerText = document.getElementById("siteAccessText");
    const openExtBtn = document.getElementById("openExtSettingsBtn");
    const doctorDot = document.getElementById("doctorDot");
    const doctorHeadline = document.getElementById("doctorHeadline");
    const doctorPill = document.getElementById("doctorPill");
    const doctorFix = document.getElementById("doctorFix");
    const doctorActionRow = document.getElementById("doctorActionRow");
    const doctorActionBtn = document.getElementById("doctorActionBtn");

    const d = doctor || {
      state: "red",
      label: "Not Connected",
      headline: "No trading tab open",
      fix: "Open a TradingView or Vest Markets chart tab to start capturing trades silently.",
      siteAccessLimited: false,
      action: null,
    };

    const tone = d.state === "green" ? "green" : d.state === "amber" ? "amber" : "red";
    doctorDot.className = `doctor-dot ${tone}`;
    doctorHeadline.textContent = d.headline || "Checking…";
    doctorPill.className = `pill ${tone}`;
    doctorPill.textContent = d.siteAccessLimited
      ? "Limited"
      : d.label || (tone === "green" ? "Connected" : tone === "amber" ? "Waiting" : "Offline");
    doctorFix.textContent = d.siteAccessLimited
      ? "Silent capture is paused until Chrome site access is set to On all sites."
      : d.fix || "";

    if (d.siteAccessLimited) {
      banner.classList.remove("hidden");
      bannerText.textContent =
        d.siteAccessBannerText ||
        "Site access is limited. Open the extension details and set it to On all sites.";
      openExtBtn.dataset.url = d.settingsUrl || "chrome://extensions/";
    } else {
      banner.classList.add("hidden");
    }

    if (d.action && !d.siteAccessLimited) {
      doctorActionRow.classList.remove("hidden");
      doctorActionBtn.textContent = d.action.label || "Fix";
      doctorActionBtn.dataset.actionType = d.action.type || "";
      doctorActionBtn.dataset.actionUrl = d.action.url || "";
      doctorActionBtn.classList.toggle("primary", tone === "red");
      doctorActionBtn.disabled = false;
    } else {
      doctorActionRow.classList.add("hidden");
    }

    return tone;
  }

  function renderDriveSync(state) {
    const dot = document.getElementById("driveDot");
    const headline = document.getElementById("driveHeadline");
    const pill = document.getElementById("drivePill");
    const detail = document.getElementById("driveDetail");
    const btn = document.getElementById("driveActionBtn");
    if (!dot || !headline || !pill || !detail || !btn) return;

    const hasAuth = Boolean(state && state.hasAuthToken) && !(state && state.authExpired);
    const pending = Number((state && state.pendingSyncCount) || 0);
    const userEmail = state && state.authUser && state.authUser.email ? state.authUser.email : "";

    if (!hasAuth) {
      dot.className = "doctor-dot amber";
      headline.textContent = state && state.authExpired ? "Drive session expired" : "Connect Google Drive";
      pill.className = "pill amber";
      pill.textContent = "Sign In";
      detail.textContent = pending > 0
        ? `${pending} trade${pending === 1 ? "" : "s"} backed up locally. Sign in once to sync live to your Drive & Journal.`
        : "Sign in once to back up every trade live to your Drive and reflect it in EdgeBook Journal.";
      btn.textContent = "Sign in & Open Journal";
      btn.className = "btn-subtle primary";
      btn.dataset.mode = "login";
      return;
    }

    if (pending > 0) {
      dot.className = "doctor-dot amber";
      headline.textContent = "Syncing to Google Drive…";
      pill.className = "pill amber";
      pill.textContent = `${pending} Queued`;
      detail.textContent = userEmail
        ? `Signed in as ${userEmail}. Backing up queued trade${pending === 1 ? "" : "s"} to your Drive.`
        : `Backing up ${pending} queued trade${pending === 1 ? "" : "s"} to your Google Drive.`;
      btn.textContent = "Sync Now";
      btn.className = "btn-subtle";
      btn.dataset.mode = "sync";
      return;
    }

    dot.className = "doctor-dot green";
    headline.textContent = "Google Drive Connected";
    pill.className = "pill green";
    pill.textContent = "Live Sync";
    detail.textContent = userEmail
      ? `Signed in as ${userEmail}. Every trade backs up live to your Drive & EdgeBook Journal.`
      : "Every closed trade backs up live to your Google Drive & EdgeBook Journal.";
    btn.textContent = "Open Web Journal";
    btn.className = "btn-subtle";
    btn.dataset.mode = "journal";
  }

  function render(state) {
    if (state && typeof state === "object") {
      lastState = Object.assign({}, lastState, state);
    }
    const openTrades = Array.isArray(lastState.openTrades) ? lastState.openTrades : [];
    const trades = Array.isArray(lastState.trades) ? lastState.trades : [];
    const dot = document.getElementById("liveDot");
    const statusText = document.getElementById("statusText");
    const content = document.getElementById("content");

    const doctorTone = renderDoctor(lastState.connectionDoctor);
    renderDriveSync(lastState);

    if (openTrades.length > 0) {
      dot.className = "live-dot green";
      statusText.className = "pill green";
      statusText.textContent = `${openTrades.length} Live`;
      content.innerHTML = openTrades
        .map((tr) => {
          const live = tr.live || {};
          const pnl = live.unrealizedPnl ?? 0;
          const cls = pnl > 0 ? "pos" : pnl < 0 ? "neg" : "";
          const rStr = live.liveR != null ? `${live.liveR >= 0 ? "+" : ""}${live.liveR}R` : "—";
          const qty = tr.remainingQuantity != null ? tr.remainingQuantity : tr.remainingQty != null ? tr.remainingQty : tr.quantity || 0;
          const avg = tr.averageEntry != null ? tr.averageEntry : tr.avgEntryPrice != null ? tr.avgEntryPrice : "—";
          const lastPx = tr.lastMarketPrice != null ? tr.lastMarketPrice : tr.lastPrice != null ? tr.lastPrice : avg;
          const sideLower = String(tr.side || "").toLowerCase();
          return `
            <div class="card">
              <div class="row">
                <span class="sym">${esc(tr.symbol)}</span>
                <span class="pill ${sideLower === "short" ? "short" : "long"}">${esc(sideLower.toUpperCase())} ${esc(qty)}</span>
              </div>
              <div class="pnl num ${cls}">${fmtMoney(pnl)}</div>
              <div class="meta num">
                <span>Avg ${esc(avg)}</span>
                <span>${esc(rStr)}</span>
                <span>Last ${esc(lastPx)}</span>
              </div>
            </div>
          `;
        })
        .join("");
    } else {
      dot.className = `live-dot ${doctorTone}`;
      statusText.className = `pill ${doctorTone}`;
      statusText.textContent = trades.length > 0 ? `${trades.length} Logged` : doctorTone === "green" ? "Ready" : doctorTone === "amber" ? "Waiting" : "Standby";
      const last = trades[0];
      if (last) {
        const cls = Number(last.pnl || 0) > 0 ? "pos" : Number(last.pnl || 0) < 0 ? "neg" : "";
        const sym = last.instrument || last.symbol || "Trade";
        const dir = String(last.direction || last.side || "").toUpperCase();
        content.innerHTML = `
          <div class="card">
            <div class="row">
              <span class="sym">${esc(sym)}</span>
              <span class="pill">Last Trade</span>
            </div>
            <div class="pnl num ${cls}">${fmtMoney(last.pnl)}</div>
            <div class="meta num">
              <span>${esc(dir)} ${esc(last.quantity || 0)}</span>
              <span>Discipline ${esc(last.psychology && last.psychology.disciplineScore != null ? last.psychology.disciplineScore : "—")}/100</span>
            </div>
          </div>
        `;
      } else {
        content.innerHTML = "";
      }
    }
  }

  // Wait for background response before closing popup so Chrome never logs
  // "The message port closed before a response was received."
  document.getElementById("openJournalBtn").addEventListener("click", async () => {
    await sendMessageWithRetry({ type: "EB_OPEN_DASHBOARD" });
    if (!window.__EB_POPUP_SIM__) {
      window.close();
    }
  });

  document.getElementById("openExtSettingsBtn").addEventListener("click", async (e) => {
    const url = e.currentTarget.dataset.url || "chrome://extensions/";
    await sendMessageWithRetry({ type: "EB_OPEN_URL", url });
    if (!window.__EB_POPUP_SIM__) {
      window.close();
    }
  });

  const driveActionBtn = document.getElementById("driveActionBtn");
  if (driveActionBtn) {
    driveActionBtn.addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      const mode = btn.dataset.mode || "login";
      if (mode === "sync") {
        btn.disabled = true;
        btn.textContent = "Syncing…";
        await sendMessageWithRetry({ type: "EB_SYNC_NOW" });
        const fresh = await sendMessageWithRetry({ type: "EB_GET_DASHBOARD_STATE" });
        if (fresh && fresh.ok) render(fresh);
        btn.disabled = false;
        return;
      }
      if (mode === "journal") {
        await sendMessageWithRetry({ type: "EB_OPEN_WEB_JOURNAL" });
        if (!window.__EB_POPUP_SIM__) window.close();
        return;
      }
      btn.disabled = true;
      btn.textContent = "Opening EdgeBook…";
      await sendMessageWithRetry({ type: "EB_START_LOGIN" });
      if (!window.__EB_POPUP_SIM__) window.close();
    });
  }

  document.getElementById("doctorActionBtn").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const actionType = btn.dataset.actionType;
    const actionUrl = btn.dataset.actionUrl;
    if (actionType === "reinject_tabs") {
      btn.disabled = true;
      btn.textContent = "Reconnecting…";
      const res = await sendMessageWithRetry({ type: "EB_REINJECT_TRADING_TABS" });
      if (res && res.state) {
        render(res.state);
      } else {
        const fresh = await sendMessageWithRetry({ type: "EB_GET_DASHBOARD_STATE" });
        if (fresh && fresh.ok) render(fresh);
      }
      btn.disabled = false;
      return;
    }
    if (actionUrl) {
      await sendMessageWithRetry({ type: "EB_OPEN_URL", url: actionUrl });
      if (!window.__EB_POPUP_SIM__) {
        window.close();
      }
    }
  });

  function connectPort() {
    if (window.__EB_POPUP_SIM__ || !api || !api.runtime || typeof api.runtime.connect !== "function") return;
    try {
      const port = api.runtime.connect({ name: "eb-popup-port" });
      port.onMessage.addListener((msg) => {
        if (!msg) return;
        if (msg.type === "STATE_UPDATE" && msg.state) {
          render(msg.state);
        } else if (msg.type === "LIVE_TICK" && msg.openTrades) {
          render({ openTrades: msg.openTrades });
        }
      });
      port.onDisconnect.addListener(() => {
        // Always consume runtime.lastError so sleeping/stopped SW never creates an unchecked error.
        void readLastError();
      });
    } catch {
      /* fallback to sendMessage + storage snapshot */
    }
  }

  // Expose controlled hook for Safari live preview
  window.__EB_POPUP__ = { render };

  // Boot: hydrate immediately from stored snapshot, then sync live state from SW with backoff retry.
  if (window.__EB_POPUP_SIM__ && window.__EB_POPUP_SIM__.initialState) {
    render(window.__EB_POPUP_SIM__.initialState);
  } else {
    readStorageSnapshot().then((snap) => {
      if (snap) render(snap);
    });
    connectPort();
    sendMessageWithRetry({ type: "EB_GET_DASHBOARD_STATE" }).then((res) => {
      if (res && res.ok) render(res);
    });
  }
})();
