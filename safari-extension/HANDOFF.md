# EdgeBook Silent Trade Capture — Manual Handoff

Everything automatable (unit tests, replay tests, mock-platform Chromium Playwright E2E, Safari visual dashboard checks, and Xcode resource sync) has been verified. Only the browser install/approval and live paper-trade clicks remain for you.

## 1. Load & Enable the Extension (Pick Safari or Chrome)

### Option A — Safari
1. Open macOS **Terminal** and run:
   ```zsh
   cd ~/ox-test && zsh safari-extension/install.sh
   ```
   *(The script validates `manifest.json`, auto-detects `/Applications/Xcode.app`, builds, signs ad-hoc, installs to `/Applications/Edgebook Quick Plan.app`, and registers the extension.)*
2. In **Safari → Settings → Developer**, check **Allow Unsigned Extensions** (enter your macOS password).
3. In **Safari → Settings → Extensions**, enable **Edgebook Quick Plan** and grant access to `tradingview.com`, `vestmarkets.com`, and `edgebook-journal.vercel.app`.

### Option B — Google Chrome (fastest, no Xcode needed)
1. Open `chrome://extensions`.
2. Toggle **Developer mode** ON (top right).
3. Click **Load unpacked** and select:
   `/Users/nandigamkanakeswararao/ox-test/safari-extension/extension`

## 2. Run ONE Paper Trade on TradingView
1. Reload your TradingView chart (`MESZ2026`) and confirm **Paper Trading** is connected at the bottom.
2. Confirm **zero** EdgeBook UI, badge, popup, or overlay appears on TradingView.
3. Execute this sequence:
   - **Open**: Buy 1 contract with an initial Stop-Loss and Take-Profit.
   - **Scale in**: Buy 1 more contract in the same direction (total qty = 2).
   - **Move SL**: Drag the Stop-Loss (e.g., toward break-even).
   - **Partial**: Close 1 contract (remaining qty = 1).
   - **Close**: Close the remaining 1 contract (or let TP/SL fill).

## 3. Verify in the Silent Journal & Export Debug Trace (if needed)
1. Click the **EdgeBook** toolbar icon to open the **EdgeBook Silent Journal** dashboard.
2. Verify your completed trade appears automatically with entry/exit, scale-in (`Added to Position`), separate partial vs. remainder P&L, SL move (`% Toward TP`), timings, discipline score, tags, and psychology narrative.
3. If any field or event missed:
   - Check **Internal Debug Log** in the dashboard.
   - Click **Dump Last 200 Events** (downloads `edgebook-last-200-events-*.json` and displays the raw → normalized event trace in the debug box).
   - Paste the JSON here so we can patch `adapters/config-tradingview.js` or `adapters/config-vestmarkets.js` directly.
