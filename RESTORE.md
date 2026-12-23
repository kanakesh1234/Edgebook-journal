# Phase 0.5 — Restored Features Audit (`RESTORE.md`)

Git history forensic audit of features removed or hidden during the previous redesign (`599473d..478687d`) across `src/components/journal/plan-trade-flow.tsx`, `src/components/journal/stop-trail-card.tsx`, `src/components/journal/autopsy.tsx`, `src/lib/stop-trail.ts`, `src/lib/embed-bridge.ts`, and `safari-extension/extension/`.

---

## 1. Trailing Stop-Loss (`StopTrailInteractive` / `stopAdjustments`)

- **What it was**: Interactive trailing SL tracker (`SL1 → SL2 → SL3...`) rendered directly inside Log Trade whenever levels were open (`levelsOpen` auto-opened on any price/SL/TP/MFE/MAE/stop adjustment). Displays initial SL, each subsequent stop move, initial → final net trailed points strip, inline `+ Trail SL2` / `+ SLn` adder, broker origin badge (`TV` / `Vest`), NY timestamp, and `fromPrice`.
- **Commit that hid/regressed it**: `478687d` (uncommitted previous redesign committed as checkpoint on top of `599473d`).
  - Removed `levelsOpen` auto-expansion state.
  - Buried both SL/TP inputs and `StopTrailInteractive` inside `<InsetDisclosureRow title="SL / TP" defaultOpen={false}>`.
  - Kept `if (slSteps.length === 0 && currentStopPrice === null) return null;` in `StopTrailInteractive`, making Trailing SL completely invisible until a user manually expanded `SL / TP` AND typed an initial SL.
- **Data keys / schema**:
  - `JournalEntry.stopLoss?: number | null`
  - `JournalEntry.initialStopLoss?: number | null`
  - `JournalEntry.stopAdjustments?: StopAdjustment[]` where `StopAdjustment = { id, kind: "sl" | "tp", label: "SL1" | "SL2"..., fromPrice: number | null, toPrice: number, move?: "initial" | "breakeven" | "trail" | "tighten" | "widen", reasonKey?: StopAdjustmentReason, note?: string, at: number, source?: "tradingview" | "manual" }`
  - `JournalEntry.exitLinkedStopId?: string | null` (links exit directly to a specific trailed SL step)
- **How the extension populates it**:
  - `vest-page-bridge.js` & `tv-page-bridge.js` emit `snapshot.stopHistory` (array of `{ price, at, label?, fromPrice? }`) and `snapshot.stopLoss`.
  - `tradingview-overlay.js` relays via `postMessage({ source: "edgebook-quick-plan-host", type: "edgebook:tv-trade-state", snapshot, sessionId })`.
  - `embed-bridge.ts` delivers to `subscribeEmbedTvSnapshot` → `PlanTradeFlow.applyTvSnapshotToFields` → `mergeTvStopHistory(...)` updates `stopAdjustments` and `stopLoss`.
- **Planned placement in redesign**: First-class visible **Risk & Trailing SL** section in the wide two-column Log Trade layout (never hidden inside a collapsed `defaultOpen={false}` disclosure). Always shows Stop Loss, Take Profit, live R:R metrics, and the Trailing SL tracker (`+ Trail SL2` / `SL1 → SL2...`) with automatic expansion when extension data arrives.

---

## 2. "How Many Times" Stop Was Adjusted + Per-Move Reason (`movedCount`, `reasonKey`, `note`)

- **Exact original definition in git history** (`src/lib/stop-trail.ts` lines 221–260 & `src/components/journal/stop-trail-card.tsx` lines 133–390, introduced in `f23ca11` and refined in `2ccdd7f` / `87f579b`):
  - **Adjustment count ("how many times")**: `trail.movedCount = Math.max(0, slSteps.length - 1)` computed by `summarizeStopTrail(stopAdjustments, direction, entryPrice)`. Displayed prominently as a badge (`"1 move · +12 pts"`, `"2 moves · +24.5 pts"`) alongside the Initial → Final strip (`SL1 21450 → SL3 21474.5 · +24.5 pts net`).
  - **Why / Reason**: Each adjustment step in `stopAdjustments` carries:
    - `reasonKey?: StopAdjustmentReason` with 6 structured options (`STOP_REASON_OPTIONS`):
      1. `breakeven` — `"Moved to breakeven"` (good)
      2. `trail-structure` — `"Trailed behind structure"` (good)
      3. `lock-profit` — `"Locked in profit"` (good)
      4. `tighten-fear` — `"Tightened out of fear"` (warn)
      5. `widen-room` — `"Widened stop for room"` (warn)
      6. `other` — `"Other"` (neutral)
    - `note?: string` (up to 140 chars, e.g. `"Trailed behind 1m displacement low"`).
  - **Auto-prompt behavior**: Whenever a stop move (`fromPrice !== null`) has no `reasonKey` yet, the inline `"Why did you adjust here?"` drawer automatically unfolds so the trader captures the reason immediately.
  - **Saved review binding**: On `saveTrade()` and `autopsy.submit()`, when `trail.movedCount > 0`, Edgebook writes:
    - `review.execution.movedStop = true`
    - `review.execution.movedStopReason = trail.summaryText` (e.g. `"Moved stop 2 times (SL1 21450 → SL3 21474.5, +24.5 pts): Trailed behind structure; Locked in profit"`)
  - **Profit-left reason (related exit reason)**: `PeakProfitLinkCard` also records `profitLeftReasonKey` (`PROFIT_LEFT_REASON_OPTIONS`) + `profitLeftReason`, persisted to `review.execution.exitedEarly = true` and `review.execution.exitedEarlyReason`.
- **Commit that hid/regressed it**: `478687d` buried `StopTrailInteractive` inside the collapsed `SL / TP` disclosure (`defaultOpen={false}`) and buried `PeakProfitLinkCard` inside the collapsed `MFE / MAE` disclosure (`defaultOpen={false}`).
- **Planned placement in redesign**: Prominently surfaced inside the visible **Risk & Trailing SL** card with an explicit adjustment counter (`0 moves` / `N moves · +/-X pts`), step-by-step trail timeline, and instant inline reason chips + note drawer whenever a move is logged manually or synced from Vest Markets / TradingView.

---

## 3. Browser Extension Sync Functionality (Vest Markets & TradingView)

- **What it was**:
  - `safari-extension/extension/vest-page-bridge.js` (added in `478687d`) and `tv-page-bridge.js` capture live & closed trades (symbol, direction, entry/exit prices & timestamps, SL, TP, `stopHistory` trail, `maxProfit`/MFE, `maxLoss`/MAE, `quantity`, `pnl`, `partialExits`, `linkedHedges`, `fees`, `brokerTradeId`, `brokerSource: "vest" | "tradingview"`).
  - `PlanTradeFlow` subscribes via `subscribeEmbedTvSnapshot` and applies snapshots via `applyTvSnapshotToFields`.
- **Regressions / gaps found in `478687d`**:
  1. `tvSnapshot` state was deleted from `PlanTradeFlow`, removing visual confirmation in Log Trade that a live Vest Markets / TradingView trade is synced (and hiding captured `brokerSource` and `fees`).
  2. Sync toast and button labels were hardcoded to `"TradingView"` even when `brokerSource === "vest"` (`"Synced from TradingView"` instead of `"Synced from Vest Markets"`).
  3. Because `SL / TP` and `MFE / MAE` disclosures defaulted to closed (`defaultOpen={false}`), synced `stopHistory` trails, adjustment counts, and MFE/MAE values arrived silently out of view without alerting the trader to fill in the stop-adjustment reasons!
  4. In non-embedded preview/testing or when `vest-page-bridge` messages arrive on `/embed/plan-trade`, `StopTrailInteractive` showed a `"TV"` badge even when `brokerSource === "vest"`.
- **Data keys / schema**: `brokerSource`, `brokerTradeId`, `fees`, `partialExits`, `linkedHedges`, `realizedPnl`, `unrealizedPnl`, `stopAdjustments`, `maxProfit`, `maxProfitPrice`, `maxProfitAt`, `maxLoss`, `maxLossPrice`, `maxLossAt`, `exitReason`, `exitLinkedStopId`.
- **Planned restoration & placement**:
  - Restore `tvSnapshot` state in `PlanTradeFlow` (used by the new scoped Log Trade view) to display a subtle, crisp live broker status pill (`Vest Markets · Live` / `TradingView · Synced` + fees when present) alongside the `Sync` button.
  - Fix broker-aware copy (`Vest Markets` vs `TradingView`) on Sync toasts and stop-step source badges (`Vest` vs `TV`).
  - Auto-surface synced Trailing SL moves (unfolding the reason prompt immediately) and MFE/MAE data without hiding them behind closed accordions.

---

## 4. Additional Everyday Fields Demoted in `478687d`

| Feature | In `599473d` | Regressed in `478687d` | Restored Placement |
|---|---|---|---|
| **Quantity** (`flow-qty` + `Stepper`) | Visible top-level field | Hidden inside collapsed `More` disclosure | Visible in **Prices & Size** section |
| **Instrument** (`flow-instrument`) + `suggestedInstruments` quick chips | Visible input + recent-instrument quick chips | Input hidden inside `More`; `suggestedInstruments` quick chips deleted | Visible in **Trade Identity** header / top row with recent-instrument quick chips |
| **MFE / MAE & Exit** (`PeakProfitLinkCard`) | Auto-visible whenever P&L or excursion present | Hidden inside collapsed `MFE / MAE` disclosure (`defaultOpen={false}`) | Inline expandable **Excursion & Exit** section that auto-opens whenever MFE/MAE/exit reason is populated (including from extension) |
| **Date & R Multiple** | Under `More detail` | Under `More` | Inline progressive disclosure (`More details`) for genuinely rare overrides |

---

## 5. Unrecoverable Items Check

All features referenced by the user (Trailing SL, adjustment count `movedCount` + per-move reasons + `review.execution.movedStop*`, and Vest Markets / TradingView extension bridge + mock payload) were **100% recovered** from git history (`599473d` and `478687d`) and `safari-extension/extension/`. Nothing was lost or invented.
