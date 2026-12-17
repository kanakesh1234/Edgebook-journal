/* EdgeBook Silent Trade Capture — Pure Connection Doctor State Machine.
 * Shared between MV3 background service worker and unit tests (Node/Vitest).
 * Derives green / amber / red connection status purely from SW-tracked tab heartbeats,
 * broker event timestamps, and chrome.permissions site-access state — never by messaging tabs.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookConnectionDoctor = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const HEARTBEAT_STALE_MS = 45_000;
  const REQUIRED_HOST_ORIGINS = [
    "https://tradingview.com/*",
    "https://*.tradingview.com/*",
  ];

  const SITE_ACCESS_BANNER_TEXT =
    "Site access is limited. Open the extension details and set it to On all sites.";

  function isTradingViewUrl(url) {
    if (!url || typeof url !== "string") return false;
    try {
      const u = new URL(url);
      if (u.protocol !== "https:" && u.protocol !== "http:") return false;
      const host = u.hostname.toLowerCase();
      return host === "tradingview.com" || host.endsWith(".tradingview.com");
    } catch {
      return false;
    }
  }

  function isVestMarketsUrl(url) {
    if (!url || typeof url !== "string") return false;
    try {
      const u = new URL(url);
      if (u.protocol !== "https:" && u.protocol !== "http:") return false;
      const host = u.hostname.toLowerCase();
      return host === "vestmarkets.com" || host.endsWith(".vestmarkets.com");
    } catch {
      return false;
    }
  }

  function platformForUrl(url) {
    if (isTradingViewUrl(url)) return "tradingview";
    if (isVestMarketsUrl(url)) return "vest";
    return null;
  }

  function isTradingUrl(url) {
    return platformForUrl(url) !== null;
  }

  function platformDisplayName(platform) {
    if (platform === "vest") return "Vest Markets";
    return "TradingView";
  }

  /**
   * Derives the Connection Doctor state from currently open tabs, SW-tracked tab records,
   * and Chrome site-access permission status.
   *
   * @param {object} params
   * @param {Array<{id: number, url?: string, title?: string, active?: boolean}>} [params.tabs]
   * @param {Record<string, object>} [params.trackedTabs]
   * @param {boolean} [params.siteAccessLimited]
   * @param {string} [params.extensionId]
   * @param {number} [params.nowMs]
   * @param {number} [params.heartbeatStaleMs]
   */
  function deriveConnectionDoctorState(params) {
    const opts = params || {};
    const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
    const staleMs = Number.isFinite(opts.heartbeatStaleMs) ? opts.heartbeatStaleMs : HEARTBEAT_STALE_MS;
    const rawTabs = Array.isArray(opts.tabs) ? opts.tabs : [];
    const tracked = opts.trackedTabs && typeof opts.trackedTabs === "object" ? opts.trackedTabs : {};
    const siteAccessLimited = Boolean(opts.siteAccessLimited);
    const extensionId = typeof opts.extensionId === "string" ? opts.extensionId : "";
    const settingsUrl = extensionId ? `chrome://extensions/?id=${extensionId}` : "chrome://extensions/";

    const tradingTabs = [];
    for (const tab of rawTabs) {
      if (!tab || tab.id == null) continue;
      const platform = platformForUrl(tab.url || "");
      if (!platform) continue;
      const rec = tracked[String(tab.id)] || null;
      const lastHeartbeatAt = rec && Number.isFinite(rec.lastHeartbeatAt) ? rec.lastHeartbeatAt : null;
      const heartbeatFresh = lastHeartbeatAt != null && nowMs - lastHeartbeatAt <= staleMs;
      const mainWorldConfirmed = Boolean(rec && rec.mainWorldConfirmed);
      const brokerEventCount = rec && Number.isFinite(rec.brokerEventCount) ? rec.brokerEventCount : 0;
      const lastBrokerEventAt = rec && Number.isFinite(rec.lastBrokerEventAt) ? rec.lastBrokerEventAt : null;
      const injected = heartbeatFresh && mainWorldConfirmed;
      const receivingBrokerData = injected && brokerEventCount > 0;

      tradingTabs.push({
        tabId: tab.id,
        url: tab.url || "",
        title: tab.title || platformDisplayName(platform),
        platform,
        injected,
        heartbeatFresh,
        mainWorldConfirmed,
        receivingBrokerData,
        brokerEventCount,
        lastHeartbeatAt,
        lastBrokerEventAt,
      });
    }

    const injectedTabs = tradingTabs.filter((t) => t.injected);
    const healthyTabs = tradingTabs.filter((t) => t.receivingBrokerData);
    const lastBrokerEventAt = healthyTabs.reduce((max, t) => {
      if (t.lastBrokerEventAt && t.lastBrokerEventAt > max) return t.lastBrokerEventAt;
      return max;
    }, 0) || null;

    if (siteAccessLimited) {
      return {
        state: "red",
        label: "Site Access Limited",
        headline: "Site access is limited",
        fix: SITE_ACCESS_BANNER_TEXT,
        siteAccessLimited: true,
        siteAccessBannerText: SITE_ACCESS_BANNER_TEXT,
        extensionId,
        settingsUrl,
        action: {
          type: "open_extension_settings",
          label: "Open Extension Details",
          url: settingsUrl,
        },
        tradingTabCount: tradingTabs.length,
        injectedTabCount: injectedTabs.length,
        healthyTabCount: healthyTabs.length,
        lastBrokerEventAt,
        tabs: tradingTabs,
      };
    }

    if (healthyTabs.length > 0) {
      const platforms = Array.from(new Set(healthyTabs.map((t) => platformDisplayName(t.platform)))).join(" & ");
      return {
        state: "green",
        label: "Connected",
        headline: "Receiving broker data",
        fix: `Connected to ${platforms}. Capturing silently even with the panel closed.`,
        siteAccessLimited: false,
        siteAccessBannerText: SITE_ACCESS_BANNER_TEXT,
        extensionId,
        settingsUrl,
        action: null,
        tradingTabCount: tradingTabs.length,
        injectedTabCount: injectedTabs.length,
        healthyTabCount: healthyTabs.length,
        lastBrokerEventAt,
        tabs: tradingTabs,
      };
    }

    if (injectedTabs.length > 0) {
      return {
        state: "amber",
        label: "Waiting for Broker",
        headline: "Tab found, no broker data yet",
        fix: "Connect Paper Trading or your broker in TradingView, or place/modify an order to start live sync.",
        siteAccessLimited: false,
        siteAccessBannerText: SITE_ACCESS_BANNER_TEXT,
        extensionId,
        settingsUrl,
        action: {
          type: "reinject_tabs",
          label: "Refresh Hook",
        },
        tradingTabCount: tradingTabs.length,
        injectedTabCount: injectedTabs.length,
        healthyTabCount: 0,
        lastBrokerEventAt: null,
        tabs: tradingTabs,
      };
    }

    if (tradingTabs.length > 0) {
      return {
        state: "red",
        label: "Not Injected",
        headline: "Not injected on trading tab",
        fix: "Trading tab is open but the capture hook isn't attached yet. Click Reconnect to inject now.",
        siteAccessLimited: false,
        siteAccessBannerText: SITE_ACCESS_BANNER_TEXT,
        extensionId,
        settingsUrl,
        action: {
          type: "reinject_tabs",
          label: "Reconnect Tab",
        },
        tradingTabCount: tradingTabs.length,
        injectedTabCount: 0,
        healthyTabCount: 0,
        lastBrokerEventAt: null,
        tabs: tradingTabs,
      };
    }

    return {
      state: "red",
      label: "Not Connected",
      headline: "No trading tab open",
      fix: "Open a TradingView or Vest Markets chart tab to start capturing trades silently.",
      siteAccessLimited: false,
      siteAccessBannerText: SITE_ACCESS_BANNER_TEXT,
      extensionId,
      settingsUrl,
      action: {
        type: "open_tradingview",
        label: "Open TradingView",
        url: "https://www.tradingview.com/chart/",
      },
      tradingTabCount: 0,
      injectedTabCount: 0,
      healthyTabCount: 0,
      lastBrokerEventAt: null,
      tabs: [],
    };
  }

  return {
    HEARTBEAT_STALE_MS,
    REQUIRED_HOST_ORIGINS,
    SITE_ACCESS_BANNER_TEXT,
    isTradingViewUrl,
    isVestMarketsUrl,
    isTradingUrl,
    platformForUrl,
    deriveConnectionDoctorState,
  };
});
