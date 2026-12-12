# Plan & Record vs. Quick Plan Overlay — Parity Matrix (`PARITY.md`)

Maps every field, control, and behaviour in Edgebook's full web-app **Plan & Record** flow (`PlanTradeFlow` with `embedded={false}`) to its **Quick Plan Extension Overlay** equivalent (`PlanTradeFlow` with `embedded={true}` + `tradingview-overlay.js`).

Legend:
- **Full parity**: Identical field, validation, and persistence in both surfaces.
- **Compact parity**: Same data and persistence, adapted for 360–400px phone-like overlay width.
- **Added in this directive**: Missing or incomplete in the overlay prior to this work; added now.

---

## 1. Step 1 — Plan (Daily Bias, Read, Feeling & Context)

| Field / Behaviour | Plan & Record (Web App) | Quick Plan Overlay (Extension) | Parity Status & Action |
|---|---|---|---|
| Daily Bias (`dailyBias.current.dailyBias`) | Bullish / Bearish / Neutral / Range chips + customisable config | Same `DailyBiasPanel` in compact layout | **Full parity** (two-way synced <2s) |
| Session / Kill Zone (`killZone` / `dailyBias.current.session`) | Auto-detected NY Kill Zone + session chips | Same `DailyBiasPanel` session chips + NY kill zone badge | **Compact parity** (two-way synced <2s) |
| Market Phase & HTF Structure (`dailyBias.current.marketPhase`, `htfStructure`) | Selectable chips + context | Same `DailyBiasPanel`; stripped `(optional)` tag | **Compact parity** (two-way synced <2s) |
| Delivery / Draw on Liquidity & Invalidation (`drawOnLiquidity`, `invalidation`) | Text inputs / chips inside Daily Bias | Same inputs inside compact `DailyBiasPanel` | **Full parity** (two-way synced <2s) |
| Plan Text / Quick Read (`thesis`) | Multiline textarea; auto-freezes `initialSnapshot` on Continue | Same textarea with focus-into-view clearance above sticky footer | **Full parity** (two-way synced <2s, focus-locked) |
| Feeling / Execution State (`emotion`) | 11 `PLAN_EMOTIONS` chips (`Calm`, `Focused`, `FOMO`, etc.) | Same chips with consistent capitalisation (`FOMO`) | **Full parity** (two-way synced <2s) |
| Feeling Reason (`emotionReason`) | Short text input (`Execution State` note) | Same input; stripped `(optional)` tag | **Full parity** (two-way synced <2s, focus-locked) |
| Setup Quality Grade (`setupQuality`) | `A+` / `A` / `B` / `C` grade | Compact 4-pill `A+` / `A` / `B` / `C` selector in Setup/Plan | **Added in this directive** (compact selector + two-way synced) |
| Instrument (`instrument`) | Default `MNQ`, persisted on plan & trade | Auto-synced from TradingView chart + editable compact instrument pill | **Added in this directive** (explicit compact pill in overlay + two-way synced) |
| Discipline Pause / 3rd-Trade Lockout (`lockOpen`) | Separate `<Modal>` over Plan step | Inline card inside overlay sheet (`inlineLock`) | **Compact parity** |
| High-Impact Macro News (`todayHighImpactMacro`) | Auto-fetched via `useMacroCalendar` | Auto-fetched via `useMacroCalendar` | **Full parity** |
| Daily Plan Carry-Forward (`dailyPlans[today]`) | Auto-hydrates saved plan for today | Auto-hydrates & stays live-synced with web app | **Full parity** (live two-way sync added) |

---

## 2. Step 2 — Setup & Pre-Trade Rules

| Field / Behaviour | Plan & Record (Web App) | Quick Plan Overlay (Extension) | Parity Status & Action |
|---|---|---|---|
| Playbook Setup Selection (`playbookId`) | 2-column `ChoiceCard` grid + `Change` button | Single/2-column compact cards + `Change` button | **Compact parity** (two-way synced <2s) |
| Pre-Trade Rule Checklist (`ruleStates`) | Interactive rows + `% kept` history + progress bar | Same rows (gold accent progress/checks instead of non-semantic green) | **Compact parity** (two-way synced <2s) |
| Win Odds Ring (`WinOddsRing`) | Header ring | Compact header ring | **Full parity** |
| Contextual Nudge (`PlanIntervention`) | Floating/modal nudge | Inline compact banner (`inline={embedded}`) | **Compact parity** |
| Mistake Watch (`watch`) | Auto-preselected from AI Brain + nudge action | Same auto-preselection + nudge action | **Full parity** (two-way synced <2s) |

---

## 3. Step 3 — Log Trade (Execution & Risk)

| Field / Behaviour | Plan & Record (Web App) | Quick Plan Overlay (Extension) | Parity Status & Action |
|---|---|---|---|
| Manual vs. Import CSV (`mode`) | Segmented control | Segmented control + compact `Sync` button | **Full parity** |
| Net P&L Hero (`pnl`, `autoPnl`) | Live P&L hero + pts / R / hold strip | Same compact hero with tabular numerals | **Full parity** (two-way synced <2s) |
| Direction (`direction`) | Long (green) / Short (red) binary choice | Same semantic Long/Short choice | **Full parity** (two-way synced <2s) |
| Entry & Exit Prices (`entryPrice`, `exitPrice`) | Side-by-side `ExecutionPriceCard` | Stacked/2-col compact `ExecutionPriceCard` | **Compact parity** (two-way synced <2s) |
| Entry & Exit NY Times (`entryTime`, `exitTime`) | Custom `NyTimePicker` (NY time) | Same `NyTimePicker` + exact-to-second lifecycle stamps (UTC→EST) | **Full parity** (two-way synced <2s) |
| Quantity (`quantity`) | Numeric input + `−`/`+` stepper | Same input + stepper | **Full parity** (two-way synced <2s) |
| Stop Loss & Take Profit (`stopLoss`, `takeProfit`) | Collapsible `levelsOpen` cards + `StatStrip` | Same cards + live TradingView SL/TP move/remove/re-add tracking | **Full parity** (two-way synced <2s) |
| Stop Trail Steps & Reasons (`stopAdjustments`) | `StopTrailInteractive` | Same + non-blocking quick-pick after live SL move | **Full parity** |
| Partial Exits & Remaining Qty (`partialExits`, `tradeEvents`) | Persisted on entry & shown in `TradeTimeline` | Live HUD count + non-blocking reason quick-pick + persisted with % of position & counterfactuals | **Added / enhanced in this directive** |
| Peak Profit / MFE / MAE & Exit Reason (`maxProfit`, `maxLoss`, `exitReason`, `profitLeftReason`) | `PeakProfitLinkCard` | Same + delayed-data (`Indicative data`) marker on price-path metrics | **Full parity + delayed-data label** |
| Trade Day & Manual R Override (`tradeDate`, `rr`) | `More detail` disclosure | Same disclosure | **Full parity** |
| Live Trade HUD (while position is OPEN) | N/A (journal is post-entry) | Compact minimized/expanded **LIVE TRADE HUD**: direction, qty, entry, live P&L, SL, TP, hold timer, trail count, partials taken, quick actions | **Added in this directive** |

---

## 4. Step 4–6 — Chart, Review (Autopsy), Done & Sync

| Field / Behaviour | Plan & Record (Web App) | Quick Plan Overlay (Extension) | Parity Status & Action |
|---|---|---|---|
| Chart Screenshots & Video (`images`, `videos`) | `ImageUploader` (upload / drag / paste) | Same + 1-tap `Capture TradingView chart` (`⌥⇧E`) & `Hide 6s` | **Full parity + TV capture** |
| Autopsy Reflection (`AutopsyBody`) | 5 reflection prompts, mistake tagger, audit | Same `AutopsyBody` in compact width | **Full parity** |
| Complete Later (`finishIncomplete`) | Advances to Done | Saves & collapses overlay (`edgebook:finish-and-collapse`) | **Compact parity** |
| Sync Indicator | Desktop rail pill (`Drive + local cache` / `Offline`) | **Single** titlebar sync dot (`synced`, `syncing`, `offline`, `conflict`) with hover/tap popover; duplicate iframe badge removed | **Fixed in this directive** |
| Two-Way Live Draft Sync | `localStorage` draft cache + Drive save | Real-time (<2s) two-way sync across Journal tab ↔ Overlay iframe via `chrome.storage.local` + `BroadcastChannel` + `postMessage`, focus-locked, merge-on-blur, per-field LWW timestamps, conflict state, offline retry queue | **Added in this directive** |
| Hold-Time & Counterfactual Analytics | `TradeTimeline` & `trade-lifecycle.ts` | Full hold-time breakdown (total, to 1st trail, between trails, partial-to-exit, time in profit vs underwater), partial %, left-on-the-table (exit / TP / SL), delayed-data disclosure | **Added / enhanced in this directive** |
