# Edgebook Quick Plan Extension Overlay — Feature Inventory (`EXT-FEATURES.md`)

Baseline inventory of the Safari Web Extension Quick Plan overlay (`safari-extension/extension/tradingview-overlay.js`, `tradingview-overlay.css`, `background.js`, `edgebook-sync.js`, `tv-page-bridge.js`, `vest-page-bridge.js`) and its embedded web-app flow (`src/app/embed/plan-trade/page.tsx`, `embed.css`, `src/lib/embed-bridge.ts`, `src/components/journal/plan-trade-flow.tsx`, `flow-ui.tsx`, `daily-bias-panel.tsx`).

All features listed here must remain working after the redesign (zero feature loss).

---

## 1. Host Window, Chrome & Positioning

| Feature | Current Implementation | Behaviour |
|---|---|---|
| Floating overlay root | `.eb-qp-root` fixed over `tradingview.com` and `vestmarkets.com` | Hosts titlebar, iframe (`/embed/plan-trade#eb_token=...&eb_theme=...`), resize handles, settings/shortcuts sheets, toast, and reason quick-pick. |
| Drag & persisted position | Pointer drag on `.eb-qp-titlebar` | Clamps to viewport, saves `{ x, y, w, h, minimized, open }` to `chrome.storage.local` (`eb_qp_window_v1`) and restores across reloads. |
| Resizing | Edge/corner resize handles (`.eb-qp-resize`) | Resizes within min/max bounds (`320–640px` width, `420–920px` height); remembers custom size. |
| Size presets | `compact` (`340×500`), `standard` (`380×560`), `large` (`440×680`) | Cycles via titlebar expand/size control or settings sheet. |
| Window controls (currently macOS traffic lights) | Red = Close & Discard Draft (`edgebook:discard-trade-draft`), Yellow = Minimize, Green = Cycle Size | Keeps exact same close/discard, minimize, and size/expand functions (traffic-light chrome to be replaced with slim drag handle + minimal controls). |
| Minimized pill | `.eb-qp-titlebar.is-pill` | Compact collapsed bar showing brand mark + status + expand button; draggable & position-persisted. |
| Water-drop auto-minimize bubble | `.is-water-bubble` (56×56 circular orb when `autoMinimize` setting is enabled) | Collapses to a corner bubble on outside click or after trade finish; click expands back to panel. |
| Keyboard shortcuts | `⌥⇧P` toggle panel, `⌥⇧E` capture TradingView chart, `⌥⇧H` hide for native screenshot, `⌘↵` / `Ctrl↵` continue/save | Registered via `manifest.json` commands, `background.js`, and in-page key listeners. |

---

## 2. Titlebar Utility Icons & Sheets

| Control | Current Icon | Action |
|---|---|---|
| **Capture chart** | Camera icon | Sends `EDGEBOOK_CAPTURE_REQUEST` to `background.js`, temporarily hides overlay cleanly (`eb-qp-capturing`), captures visible tab PNG, and posts image into iframe (`edgebook:screenshot`) to attach to the trade. |
| **Hide for native screenshot** | Eye icon | Hides the overlay for 6 seconds (`hideTemporarilyForNativeCapture`) so the trader can take a clean macOS screenshot (`⌘⇧4`) without overlay chrome, then restores automatically. |
| **Settings** | Sliders icon | Opens in-overlay settings sheet: Theme (`dark` / `light`), Glass opacity, Auto-minimize toggle, Window size presets, Keyboard shortcuts reference, Sign-in / Open Journal link. |
| **Sync / Connection status** | Status dot in titlebar (`.eb-qp-status`) + duplicate `syncBadge` inside iframe header | Shows connection/sync state (`synced`, `syncing`, `offline`, `conflict`, `signed-out`); tap/hover reveals details and retry action. |

---

## 3. All 6 Embedded Flow Steps & Fields

The iframe renders `<PlanTradeFlow embedded />` with order `["plan", "setup", "trade", "chart", "autopsy", "done"]` (5 rail steps when Playbook setups exist, 4 when no playbook setups exist; `done` collapses/resets in embedded mode).

### Step 1: Plan (`step === "plan"`)
- **Daily Bias Panel (`DailyBiasPanel`)**:
  - **Daily Bias**: Bullish / Bearish / Neutral / Range chips (customisable via `dailyBiasConfig`).
  - **Session / Kill Zone**: Asian / London / NY AM / NY PM / Outside Kill Zone (auto-detected NY kill zone + selectable chips).
  - **HTF Structure & Liquidity / Delivery**: Draw on Liquidity (`drawOnLiquidity`), Invalidation (`invalidation`), Market Phase context, Liquidity / SMT / Key Levels chips, and custom bias tags.
  - **Quick Read / Plan Thesis** (`thesis`): Free-text market narrative; auto-freezes `initialSnapshot` on Continue.
  - **Execution State (Feeling)** (`emotion`): `CALM`, `FOCUSED`, `CONFIDENT`, `UNCERTAIN`, `FOMO`, `ANXIOUS`, `FRUSTRATED`, `REVENGE-PRONE`, `TIRED`, `DISTRACTED`, `OTHER`.
  - **Feeling Reason** (`emotionReason`): Short free-text note explaining emotional state.
  - **Setup Quality Grade** (`setupQuality`): `A+`, `A`, `B`, `C` (when enabled/carried).
  - **Instrument** (`instrument`): Default `MNQ`, synced from TradingView chart symbol or edited.
  - **Discipline Pause / Third-Trade Lockout Gate**: Inline confirmation gate when 1+ losses already occurred today (`lossesToday >= 1` / `>= 2`).
- **Footer**: Gate hint + `Continue` primary CTA.

### Step 2: Setup (`step === "setup"`, shown when Playbook has setups)
- **Plan Summary Pill**: Tappable pill showing today's Daily Bias dot + label to jump back to Plan.
- **Playbook Setup Selector**: `ChoiceCard` grid (auto-selects when 1 setup exists; `Change` button when multiple).
- **Win Odds Ring** (`WinOddsRing`): Historical win probability from `draftPlan`, `entries`, and `plans`.
- **Contextual Minato Nudge** (`PlanIntervention`): Inline discipline/risk reminder with action/dismiss/mute.
- **Pre-Trade Rules Checklist**: Interactive checkboxes for each rule in the selected Playbook setup + historical `% kept` badge + completion progress bar.
- **Mistake Watch Auto-Preselection**: Silently pre-selects high-confidence trap keys from `analyzePreTradeThought`.
- **Footer**: `Back`, skipped-rules count hint, `Continue`.

### Step 3: Log Trade (`step === "trade"`)
- **Mode Switcher**: `Manual` vs `Import CSV` segmented control + `Sync` button (forces fresh `edgebook:request-tv-state` from TradingView).
- **Live P&L Hero (`LivePnlHero`)**: Auto-calculated from Direction + Entry + Exit + Qty + instrument point value (with manual override & reset-to-auto), plus live Move (pts), Realized R, and Hold Duration strip.
- **Direction**: `Long` / `Short` binary choice.
- **Entry & Exit (`ExecutionPriceCard`)**: Entry price + NY time picker (`NyTimePicker`), Exit price + NY time picker, chronological validation, auto-inferred exit reason badge (`TP`, `SL`, `TRAILED SL`, `BREAKEVEN`, `MANUAL`), high-impact macro news pills for trade date.
- **Quantity**: Numeric input + `−`/`+` stepper.
- **Stop Loss & Take Profit (progressive disclosure)**: SL & TP price cards, tick-aware stepping, directional validation (`levelNote`), `StatStrip` (Risk pts, Reward pts, R:R, Realized R), and `StopTrailInteractive` (SL1 → SL2 → SL3 trail steps with reasons).
- **Peak Profit / MFE / MAE & Exit Link (`PeakProfitLinkCard`)**: Max profit ($ and price), Max loss ($ and price), Exit reason, Linked stop step, Profit-left-on-table reason chip + note.
- **More Detail disclosure**: Trade Day (`date` input, max today) and manual `R multiple` override.
- **Import CSV mode**: File picker, parsed trade preview list, batch import.
- **Footer**: `Back`, validation hint, `Save trade` primary CTA.

### Step 4: Chart (`step === "chart"`)
- **Capture TradingView Chart CTA**: One-tap button (`⌥⇧E`) to hide overlay and capture chart PNG directly into `ImageUploader`.
- **Image & Video Uploader (`ImageUploader`)**: Supports drag/drop, file picker, clipboard paste (`⌘V`), up to 10 screenshots + captions, and screen recordings, cached to IndexedDB & synced to Drive.
- **Footer**: `Back`, `Complete later` quiet button, `Continue` primary CTA.

### Step 5: Review / Autopsy (`step === "autopsy"`)
- **Autopsy Body (`AutopsyBody`)**: Compact trade facts summary + structured reflection (Followed setup?, Followed risk?, What went well, What went poorly, Cause/mistake tagger, Lesson, Notes, Add chart shortcut).
- **Footer**: `Back`, `Complete later`, `Finish` primary CTA.

### Step 6: Done (`step === "done"`)
- In embedded mode, `Finish` / `Complete later` flushes offline images, retries Drive sync, clears draft cache, resets flow cleanly, and posts `edgebook:finish-and-collapse` to collapse the overlay.
- In full-app mode, displays confirmation check, Risk Meter ("Today vs limit"), and "Review with MINATO" link.

---

## 4. Live TradingView Bridge, Lifecycle Capture & Sync Behaviour

- **Passive TradingView Bridge (`tv-page-bridge.js`)**: Taps `fetch`, `XHR`, `WebSocket` (`qsd` live quotes + pushstream broker updates), React fiber broker stores, and TradingView chart model/lineDataSources to detect open positions, working SL/TP orders, partial exits, final closes, and linked hedges.
- **Vest Markets Bridge (`vest-page-bridge.js`)**: Parallel bridge for Vest Markets perpetuals.
- **Lifecycle Event Tracking (`tradingview-overlay.js`)**: Tracks `entry`, `sl_move`, `tp_move`, `tp_cancel`, `partial_exit`, `final_exit`, 1-minute `pricePath` samples, and 30-minute `postExitPath` continuation samples.
- **Non-Blocking Reason Quick-Pick**: Toast/chip picker appearing after SL moves or partial exits so the trader can tag a reason in 1 tap or ignore without blocking persistence.
- **Cross-Context Sync (`edgebook-sync.js`, `background.js`, `embed-bridge.ts`)**:
  - Auth token (`eb_token`) mirrored from Edgebook tab to extension storage for authenticated iframe embed.
  - Journal save ping (`eb_ping` / `EDGEBOOK_JOURNAL_CHANGED`) notifies overlay iframe (`edgebook:refresh-journal`) to pull updated Drive/store state.
  - Draft cache (`edgebook:active-plan-draft:v1`) persists in-progress form fields across reloads (to be upgraded in Step 3 to live <2s two-way field sync with focus-lock and conflict resolution).
