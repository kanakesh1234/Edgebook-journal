/* EdgeBook Silent Trade Capture — Isolated Selector & Endpoint Config for TradingView.
 * Patch this single file when TradingView changes DOM structure, toast wording, or paper/broker endpoints.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookTradingViewConfig = api;
})(typeof globalThis !== "undefined" ? globalThis : window, function () {
  "use strict";

  return Object.freeze({
    platform: "tradingview",
    hostMatch: /(^|\.)tradingview\.com$/i,

    // Passive network URL patterns (paper trading & integrated brokers)
    networkPatterns: {
      positions: /(paper[-_.]?trading|trading\/accounts?|broker|accounts?)\b[^?#]*\/(positions?|state|executions?|fills?|trades?|history|close)/i,
      orders: /(paper[-_.]?trading|trading\/accounts?|broker|accounts?)\b[^?#]*\/(orders?|place|modify|cancel|bracket)/i,
      balanceHistory: /(paper[-_.]?trading|trading\/accounts?|broker|accounts?)\b[^?#]*\/(balance[-_.]?history|ledger|transactions|account[-_.]?history|journal|statement|history|balance)/i,
      anyBroker: /(papertrading\.tradingview\.com|paper[-_.]?trading|\/trading\/|\/broker\/|\/accounts?\/[^?#]*\/(positions?|orders?|executions?|state|history|balance|ledger|transactions|close|modify|cancel|bracket))/i,
      wsChannels: /(position|order|execution|trade|balance|quote|price|qsd|broker|paper)/i,
    },

    // Root containers where TradingView mounts toast notifications dynamically
    toastRootSelectors: [
      '#overlap-manager-root',
      '[data-name="toast-container"]',
      '[class*="toastsLayer" i]',
      '[class*="toastContainer" i]',
      '[class*="notifications" i]',
    ],

    // Optional DOM selectors (used ONLY as a secondary cross-check when bottom panel is visible)
    selectors: {
      bottomPanel: [
        '[data-name="bottom-widgetbar-content"]',
        '#bottom-area',
        '[data-name="trading-panel"]',
        '.bottom-widgetbar-content',
        '[class*="bottom-widgetbar"]',
      ],
      positionsTabActive: [
        '[data-name="positions-tab"][aria-selected="true"]',
        '[role="tab"][aria-selected="true"][id*="position" i]',
        '[data-name="positions-table"]',
        '[data-name="positions"]',
      ],
      emptyPositionsMarkers: [
        '[data-name="positions-empty"]',
        '[class*="emptyState" i]',
      ],
      positionTables: [
        '[data-name="positions-table"]',
        '[data-name="positions"] table',
        'table[class*="positions" i]',
        'div[data-name="trading-panel"] table',
        '[data-name="bottom-widgetbar-content"] table',
        '#bottom-area table',
      ],
      positionRows: [
        '[data-name="positions-table"] tbody tr',
        '[data-name="positions"] tbody tr',
        '[data-role="position-row"]',
        '[data-name="position-row"]',
        'div[data-name="trading-panel"] table tbody tr',
        'table[class*="positions" i] tbody tr',
      ],
      orderTables: [
        '[data-name="orders-table"]',
        '[data-name="orders"] table',
        'table[class*="orders" i]',
      ],
      orderRows: [
        '[data-name="orders-table"] tbody tr',
        '[data-name="orders"] tbody tr',
        '[data-role="order-row"]',
        '[data-name="order-row"]',
        'table[class*="orders" i] tbody tr',
      ],
      balanceHistoryTables: [
        '[data-name="balance-history-table"]',
        '[data-name="account-history-table"]',
        '[data-name="history-table"]',
        'table[class*="accountHistory" i]',
        'table[class*="balanceHistory" i]',
      ],
      toastContainers: [
        '[data-name="toast"]',
        '[data-role="toast"]',
        '[role="alert"]',
        '[aria-live="polite"]',
        '[aria-live="assertive"]',
        '[class*="toast" i]',
        '[class*="notification" i]',
      ],
      symbolCell: [
        '[data-field="symbol"]',
        '[data-column-id="symbol"]',
        '[data-name="symbol"]',
        'td:nth-child(1)',
      ],
      sideCell: [
        '[data-field="side"]',
        '[data-column-id="side"]',
        '[data-name="side"]',
        'td:nth-child(2)',
      ],
      qtyCell: [
        '[data-field="qty"]',
        '[data-field="quantity"]',
        '[data-column-id="qty"]',
        '[data-column-id="quantity"]',
        '[data-name="qty"]',
        'td:nth-child(3)',
      ],
      avgPriceCell: [
        '[data-field="avgPrice"]',
        '[data-field="avg_price"]',
        '[data-field="price"]',
        '[data-column-id="avgPrice"]',
        '[data-column-id="price"]',
        '[data-name="avg-price"]',
        'td:nth-child(4)',
      ],
      slCell: [
        '[data-field="stopLoss"]',
        '[data-field="stop_loss"]',
        '[data-column-id="stopLoss"]',
        '[data-name="stop-loss"]',
      ],
      tpCell: [
        '[data-field="takeProfit"]',
        '[data-field="take_profit"]',
        '[data-column-id="takeProfit"]',
        '[data-name="take-profit"]',
      ],
      lastPriceEl: [
        '[data-name="legend-series-item"] [class*="valueValue"]',
        '[data-name="legend-source-item"] [class*="valueValue"]',
        '[class*="price-axis-last-value"]',
        '[data-field="lastPrice"]',
        '[data-column-id="lastPrice"]',
      ],
      activeSymbolEl: [
        '#header-toolbar-symbol-search',
        '[data-name="legend-source-title"]',
      ],
    },

    // Polling & debounce intervals (ms)
    domScanDebounceMs: 300,
    fallbackPollMs: 2000,
    toastDedupeMs: 1500,
    priceTickThrottleMs: 250, // 4/sec to UI (TradeBuilder stores 1/sec)
  });
});
