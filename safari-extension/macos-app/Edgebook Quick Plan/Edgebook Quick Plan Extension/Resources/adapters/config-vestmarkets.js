/* EdgeBook Silent Trade Capture — Isolated Selector & Endpoint Config for Vest Markets.
 * Patch this single file when Vest Markets changes DOM structure or REST/WS endpoints.
 */
(function (root) {
  "use strict";

  root.EdgeBookVestConfig = Object.freeze({
    platform: "vest",
    hostMatch: /(^|\.)vestmarkets\.com$/i,

    // Passive network URL patterns (Vest v3 REST & WebSocket observed on next.vestmarkets.com)
    networkPatterns: {
      account: /\/v\d+\/accounts?|\/v\d+\/user-state|\/api\/.*account/i,
      positions: /\/v\d+\/positions(\/(opened|opened-orders|open|append|reduce|close|tpsl|take-profit|stop-loss))?|\/api\/.*positions/i,
      orders: /\/v\d+\/(orders|positions\/opened-orders|positions\/(tpsl|take-profit|stop-loss|cancel-order))|\/api\/.*orders/i,
      fills: /\/v\d+\/(fills|trades|executions)|\/api\/.*(fills|trades|executions)/i,
      ticker: /\/v\d+\/ticker(\/latest|\/24hr)?|\/mark/i,
      wsChannels: /(position|order|fill|trade|account_state|vest_events|@ticker|tickers|markPrice)/i,
    },

    // DOM selectors for Vest Markets Positions & Open Orders tables
    selectors: {
      positionsContainer: [
        '[data-testid="positions-table"]',
        '[data-tab="positions"]',
        'section[aria-label*="Positions" i]',
        'div[class*="positions" i]',
      ],
      positionRows: [
        '[data-testid="position-row"]',
        '[data-testid="positions-table"] tbody tr',
        'table[data-table="positions"] tbody tr',
        'div[class*="positions" i] table tbody tr',
      ],
      orderRows: [
        '[data-testid="order-row"]',
        '[data-testid="orders-table"] tbody tr',
        'table[data-table="orders"] tbody tr',
        'div[class*="orders" i] table tbody tr',
      ],
      symbolCell: [
        '[data-testid="position-symbol"]',
        '[data-field="symbol"]',
        '[data-column="market"]',
        'td[data-col="market"]',
        'td:nth-child(2)',
        'td:nth-child(1)',
      ],
      sideCell: [
        '[data-testid="position-side"]',
        '[data-field="side"]',
        '[data-column="side"]',
        'td:nth-child(2)',
      ],
      qtyCell: [
        '[data-testid="position-size"]',
        '[data-field="size"]',
        '[data-field="qty"]',
        '[data-column="value"]',
        'td:nth-child(3)',
      ],
      avgPriceCell: [
        '[data-testid="position-entry"]',
        '[data-field="entryPrice"]',
        '[data-column="openPrice"]',
        'td:nth-child(4)',
      ],
      markPriceCell: [
        '[data-testid="position-mark"]',
        '[data-field="markPrice"]',
        '[data-column="midPrice"]',
        'td:nth-child(5)',
      ],
      slCell: [
        '[data-testid="position-sl"]',
        '[data-field="stopLoss"]',
        '[data-column="tpsl"]',
        'td:nth-child(8)',
      ],
      tpCell: [
        '[data-testid="position-tp"]',
        '[data-field="takeProfit"]',
        '[data-column="tpsl"]',
        'td:nth-child(8)',
      ],
      pnlCell: [
        '[data-testid="position-pnl"]',
        '[data-field="unrealizedPnl"]',
        '[data-column="unrealizedPnl"]',
        'td:nth-child(6)',
      ],
    },

    domScanDebounceMs: 350,
    fallbackPollMs: 2000,
  });
  if (typeof module === "object" && module.exports) {
    module.exports = root.EdgeBookVestConfig;
  }
})(typeof globalThis !== "undefined" ? globalThis : window);
