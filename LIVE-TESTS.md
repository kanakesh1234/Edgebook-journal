# Live Paper-Trading Verification Script (`LIVE-TESTS.md`)

**Status:** Pending CME Market Open (**Sunday 6:00 PM New York / 23:00 UTC**).  
While the chart displays `Closed`, paper orders will not fill and live trail/partial/timing metrics cannot be verified.

---

## Pre-Flight Safety Checklist (MANDATORY BEFORE EVERY ORDER)

1. **Account Label Check:** Confirm the TradingView bottom panel explicitly displays **`Paper Trading`** (screenshot before placing any order). Stop immediately at any login/SSO/permission prompt.
2. **DO NOT TOUCH LEFTOVER POSITION:** There is an existing open paper position (**1 contract short, roughly −706 USD, no SL/TP**). **Do NOT close, reverse, or modify it** unless explicitly instructed. Run the scenarios below on a **different futures contract** (e.g. `MES` if the leftover position is on `MNQ`, or confirm with the user first before touching `MNQ`).
3. **Localhost & Extension Check:**
   - Start dev server: `npm run dev` (`http://localhost:3000`).
   - Confirm Safari extension is rebuilt from `fix/restore-baseline-qa` with temporary localhost patches active.
   - Open two windows side by side:
     - **Window A:** Edgebook Journal (`http://localhost:3000`) → Plan & Record modal open.
     - **Window B:** TradingView (`https://www.tradingview.com/chart/...`) → Quick Plan overlay open (`⌥⇧P`).

---

## Part A — Two-Way Auto-Sync Live Test (Can Run Before Market Open)

1. **Journal → Overlay:** Type `"London sweep into NY open"` in Journal Step 1 quick read. Verify it appears in Overlay Step 1 within **≤ 2 seconds** without reload. Record elapsed time and capture side-by-side screenshot.
2. **Overlay → Journal:** Change Bias, Emotion (`FOMO`), Emotion reason, Instrument (`MNQ`), Quality (`A+`), and Setup choice in Overlay. Verify every field updates in Journal within **≤ 2 seconds** without reload.
3. **Focus-Lock & Merge-on-Blur:** Keep cursor focused in Overlay quick read while editing the same field in Journal. Verify Overlay text is **not overwritten while typing**. Blur the Overlay input and confirm timestamp LWW merge resolves cleanly and the sync dot reflects the conflict state (`data-state="conflict"`) with field details in its popover.
4. **Simultaneous Edit (< 1 second apart):** Edit two different fields simultaneously in both windows; confirm zero lost text.
5. **Offline Queue:** Toggle network offline, edit a field, reload/reconnect, verify queued change flushes idempotently and sync dot returns to `synced`.
6. **Cleanup:** Reset/clear all QA test text afterwards (including any leftover test plan text).

---

## Part B — Live Paper-Trading Scenarios (Run After Market Opens)

For **each** of the 7 scenarios, capture and compare:
- **(a)** TradingView chart + Paper Trading panel
- **(b)** Quick Plan Overlay **Live Trade HUD** (minimized pill while open)
- **(c)** Saved Edgebook Journal record **after full page reload** (Plan & Record, Autopsy, Analytics)

### Scenario 1: Long, Qty 1, SL & TP Set → Closed at TP
- Place Long `qty 1` with explicit SL and TP.
- Minimize overlay → confirm Live Trade HUD shows `LONG`, `1`, entry price, live P&L, SL, TP, hold timer, `Trails 0`, `Partials 0`.
- Let price hit TP (or move TP close to market to trigger TP fill).
- Verify saved record: exact entry/exit timestamps (to the second), entry/exit price, `qty 1`, `exitReason: "tp"`, realized P&L, hold duration, MFE/MAE.

### Scenario 2: Short, Qty 1 → Closed at SL
- Place Short `qty 1` with SL and TP.
- Let price hit SL.
- Verify saved record: exact entry/exit timestamps, `exitReason: "sl"`, realized P&L, hold duration.

### Scenario 3: Qty 3 with Two Partials (Different Sizes & Prices + Reasons) → Final Close
- Enter `qty 3` with SL & TP.
- **Partial 1:** Close `1` contract; pick reason in quick-pick popup (e.g., `Key level` + note). Confirm HUD shows `Partials 1` and remaining qty `2`.
- **Partial 2:** Close `1` contract at a different price; pick reason (e.g., `Lock profit` + note). Confirm HUD shows `Partials 2` and remaining qty `1`.
- **Final Close:** Close remaining `1` contract.
- Verify saved record:
  - Remaining qty after each partial (`3 → 2 → 1 → 0`).
  - Each partial's price, qty, `% of position` (`33.33%`), timestamp, realized P&L, and reason.
  - Hold-time analysis: total hold, time from entry to each partial, time from each partial to final close.

### Scenario 4: SL Trailed 3 Times with Reasons
- Enter `qty 1` with initial SL.
- Drag SL 3 separate times (waiting ≥ 1s between moves so each settles), picking a distinct reason in the quick-pick popup each time (`Breakeven`, `Structure`, `Lock profit`).
- Confirm HUD shows `Trails 3`.
- Verify every SL move in saved record: new SL, old SL, distance moved (pts), gap between live price and SL at that moment, time since entry, time since previous trail, trail count (`1, 2, 3`), and reason.

### Scenario 5: TP & SL Edited After Entry (Moved, Removed, Re-Added)
- Enter `qty 1` with SL and TP.
- Move TP → cancel/remove TP → re-add TP.
- Move SL → cancel/remove SL → re-add SL.
- Verify lifecycle event log captures `tp_move`, `tp_cancel`, `tp_move`, `sl_move`, `sl_cancel`, `sl_move` with exact timestamps and prices.

### Scenario 6: Partial Early → Runs On vs. Reverses (Left-on-the-Table Math)
- **6a (Runs On):** Enter `qty 2`, take 1 partial early, let runner continue in profit, close runner. Verify `postExitPath` / left-on-the-table math shows missed profit on the early partial vs runner.
- **6b (Reverses):** Enter `qty 2`, take 1 partial in profit, let price reverse and stop out remainder. Verify realized partial profit protected overall P&L and left-on-the-table / saved-by-partial metrics match raw prices.

### Scenario 7: Manual Close, Back-to-Back Trades, Mid-Trade Reload, Extension Reconnect
- **7a Manual Close:** Close open position manually; confirm `exitReason: "manual"`.
- **7b Back-to-Back Trades:** Close Trade A, save, immediately open Trade B; confirm zero stale data leaks from Trade A into Trade B.
- **7c Mid-Trade Page Reload:** Reload TradingView while a position is open; confirm `eb_lifecycle_ledger_v1` hydrates existing events, trail count, and entry timestamp without resetting.
- **7d Extension Reconnect:** Disable/re-enable or toggle overlay mid-trade; confirm offline queue flushes cleanly and no events are duplicated.

---

## Part C — Post-Test Cleanup

1. Delete all QA test trades and QA daily plans from Edgebook Journal.
2. Confirm the leftover 1-contract short position was never modified.
3. Revert the 3 temporary uncommitted `localhost:3000` extension patches before any commit or production build.
