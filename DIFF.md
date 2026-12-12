# Plan & Record vs Quick Plan Overlay — Parity Diff (`DIFF.md`)

**Branch:** `fix/restore-baseline-qa`  
**Audit Date:** 2026-12-12  
**Sources Compared:**
- **Journal Plan & Record:** `src/components/journal/plan-trade-flow.tsx` (`embedded={false}`), `src/components/journal/flow-ui.tsx`, `src/components/journal/daily-bias-panel.tsx`, `src/app/globals.css`
- **Quick Plan Overlay:** `src/app/embed/plan-trade/page.tsx` (`<PlanTradeFlow open={true} embedded={true} />`), `src/app/embed/plan-trade/embed.css`, `safari-extension/extension/tradingview-overlay.js`, `safari-extension/extension/tradingview-overlay.css`

---

## 1. Root Cause of the Observed Visual Mismatch

1. **Stale installed Safari extension (primary cause of the 6-step / `"Any news or events today?"` mismatch):**  
   The installed Safari app (`/Applications/Edgebook Quick Plan.app`) had been built from production (`https://edgebook-journal.vercel.app`, still on `main`), which rendered the legacy 6-step Plan & Record flow (`"Any news or events today?"`, traffic-light/window buttons, duplicate sync indicators, `"Step 1 of 6"`). On `fix/restore-baseline-qa`, `/embed/plan-trade` already renders the **exact same `<PlanTradeFlow />` React component** as the journal modal.
2. **Real remaining parity drifts on `fix/restore-baseline-qa` (fixed in Step 3):**  
   Even when pointed at `http://localhost:3000`, four concrete drifts remained between the journal modal and the compact overlay. All four have been resolved.

---

## 2. Step-by-Step Comparison (Structure, Fields, Labels, Microcopy)

| Step | Journal Plan & Record (`embedded={false}`) | Quick Plan Overlay (`embedded={true}`) | Status |
| :--- | :--- | :--- | :--- |
| **Step Count & Order** | 5 active steps + Done (`plan → setup → trade → chart → autopsy → done`; `setup` omitted if playbook empty) | Identical (`order` array in `plan-trade-flow.tsx`) | **Exact Match** |
| **Stepper Chrome** | Desktop left vertical rail (`Plan`, `Setup`, `Log trade`, `Chart`, `Review`) + date + sync pill; mobile top segmented bar (`h-[3px]`) | Compact top segmented progress bar (`h-[3px]`, `role="progressbar"`) with accessible step name + single sync dot in overlay titlebar (no `"Step 1 of 6"` text) | **Match (compact mode)** |
| **Step 1: Plan** | Title `"Plan"`, `DailyBiasPanel` (Bias, HTF/LTF/Delivery, Quick read, Execution state + reason), Instrument selector (`MNQ/NQ/MES/ES/GC/CL` + custom), Quality (`A+/A/B/C`) | Identical component, fields, labels, chips, validation (`"Select bias or write a read"`) | **Exact Match** |
| **Step 2: Setup** | Plan pill shortcut, Playbook selector / rules checklist with progress bar, `% kept` badges, `WinOddsRing`, Minato `PlanIntervention` | Identical component, fields, labels, validation (`"Choose a setup"` / `"{n} unchecked"`) | **Exact Match** |
| **Step 3: Log trade** | `Manual \| Import CSV` segmented control, `LivePnlHero`, `Direction` (`Long`/`Short`), `Entry & exit` cards, `Quantity` + stepper, `Add stop loss & take profit`, `StopTrailInteractive`, `PeakProfitLinkCard`, `More detail` (`Day`, `R multiple`) | **Before Step 3 fix:** had an overlay-only inline `Sync` button beside `Manual \| Import CSV`. **After Step 3 fix:** inline `Sync` button removed from Step 3 and moved into the overlay `⋯` overflow menu (`"Sync from TradingView"`). | **Fixed — Exact Match** |
| **Step 4: Chart** | Title `"Add your chart"`, subtitle `"Screenshots & trade screen recording."`, `ImageUploader` (max 2) | Same + `"Capture TradingView chart"` (`⌥⇧E`) action button (preserved because TradingView tab capture is a core overlay feature tested by `tests/journal/remove-screen-recording.test.ts`) | **Deliberate Overlay Affordance** |
| **Step 5: Review (Autopsy)** | `AutopsyBody` (`useAutopsy`), `"Complete later"`, `"Finish"` | Identical component, fields, validation, and actions; `"Finish"` collapses overlay cleanly | **Exact Match** |
| **Step 6: Done** | `"Logged."`, `RiskMeter`, `"Review with MINATO"` | Collapses overlay + shows `"Trade saved to Drive"` toast (never blocks chart) | **Match (compact mode)** |

---

## 3. Token & Style Diff (Before vs After Step 3 Fix)

| Element / Token | Journal (`globals.css` / `flow-ui.tsx`) | Overlay Before Fix | Overlay After Fix |
| :--- | :--- | :--- | :--- |
| **Canvas / Surface / Raised / Overlay** | `#0b0b0e` / `#131317` / `#1b1b21` / `#222229` | Matched (`--eb-*`) | **Exact Match** |
| **Borders (`line` / `line-soft` / `line-strong`)** | `#26262f` / `#1d1d24` / `#3a3a47` | Matched (`--eb-*`) | **Exact Match** |
| **Text (`ink` / `muted` / `faint`)** | `#f4f1ea` / `#a8a399` / `#78736a` | Matched (`--eb-*`) | **Exact Match** |
| **Accents (`gold` / `gold-strong` / `gold-deep` / `on-gold`)** | `#d8b36a` / `#cfa556` / `#b28d45` / `#18130a` | Matched (`--eb-*`) | **Exact Match** |
| **Semantic P&L (`profit` / `loss`)** | `#49b675` / `#e06c75` | Matched (`--eb-*`) | **Exact Match** |
| **Font Family** | `"Inter Variable", -apple-system, ...` | Shell CSS omitted `"Inter Variable"` & `"SF Pro Display"` | **Fixed — Exact Match** |
| **Card Border Radii** | `22px` / `26px` (`rounded-[22px]`, `rounded-[26px]`) | `embed.css` forced `16px !important` | **Fixed — Exact Match** |
| **Input / Textarea Radii** | `16px` (`rounded-2xl`) | `embed.css` forced `13px` / `12px !important` | **Fixed — Exact Match** |
| **Chip & BinaryChoice Buttons** | `flow-ui.tsx` (`min-h-11` / `rounded-full` / `14px`) | `embed.css` forced `min-height: 34px !important; font-size: 12.5px !important;` | **Fixed — Exact Match** |
| **Primary CTA Button** | Flat champagne gold (`bg-gold text-on-gold`), no glow | Matched | **Exact Match** |
| **Base Body Font Size** | Inherited (`14px` / `15px` per component) | `embed.css` forced `.eb-embed-flow { font-size: 13.5px }` | **Fixed — Exact Match** |
| **Header Chrome & Tooltips** | Modal header with close button | Slim drag handle + minimal minimize/close + `⋯` menu, but header buttons had native `title="..."` attributes that could linger as macOS tooltips | **Fixed — native `title` removed; `aria-label` kept** |

---

## 4. Deliberate Compact-Layout-Only Differences (Documented)

1. **Width & Single-Column Density:** Overlay is fixed-range `360–400px` (`default 380px`), always uses single-column layout (`desktop = embedded ? false : desktopScreen`), and tightens vertical stack gaps (`space-y-8 → 14px`, `space-y-6 → 12px`, `space-y-5 → 10px`, `pt-7 → 14px`, `pt-6 → 12px`).
2. **Oversized Hero Numerals:** `#flow-pnl` (`30px`), `#flow-qty` (`20px`), and price inputs (`18px`) scale down slightly so 5-digit futures prices (`21,450.25`) never clip at `360px` width.
3. **Scroll Fade Masks & Sticky Blurred Footer:** `.eb-embed-scroll` applies top (`12px`) and bottom (`24px`) alpha fade masks + `scroll-padding-bottom: 88px` so focused inputs never hide behind the sticky footer.
4. **Overlay-Specific TradingView Actions:**
   - **Titlebar:** Slim drag handle, single sync dot (popover on click), Camera capture button, `⋯` overflow menu (now hosting `"Sync from TradingView"`, `"Hide 6s for capture"`, `"Window size"`, `"Settings"`, `"Open Edgebook"`), Minimize-to-pill / Live Trade HUD, Close.
   - **Step 4 (`Chart`):** Keeps `"Capture TradingView chart"` (`⌥⇧E`) button inside Step 4 (verified required by `tests/journal/remove-screen-recording.test.ts`).

---

## 5. Architecture Decision (5 Lines)

We chose **(c) Authenticated same-app iframe (`/embed/plan-trade`) rendering `<PlanTradeFlow open embedded />` inside the extension's gold-on-black floating shell**, which already delivers **(a)'s single-component source of truth** without duplicating Next.js/React/Tailwind bundles. Safari's third-party cookie / ITP blocking is bypassed because `edgebook-sync.js` syncs the signed-in Bearer session token (`eb_session_token`) into `storage.local` and injects it via URL hash + `postMessage` (`bootstrapEmbedBridge()`). TradingView's CSP does not block our extension-injected iframe pointing to Edgebook, and the iframe naturally isolates Edgebook CSS from TradingView's DOM without Shadow DOM portal/event-retargeting bugs. Because both Journal Plan & Record and the overlay execute the exact same React component and `globals.css` tokens, structural or visual drift is structurally impossible once `embed.css` is restricted to layout-only rules. Refactoring `embed.css` and removing the Step 3 inline `Sync` button leaves Journal Plan & Record (`embedded={false}`) 100% untouched.

---

## 6. Verification Notes & Gaps

- **Automated Token & Style Diff:** Verified via `node scripts/diff-plan-overlay-styles.mjs` (0 unintended token drifts).
- **Live Side-by-Side Safari Screenshots:** Not captured in this session because macOS Safari UI automation was blocked by the host security policy on unsigned extension prompts, and Playwright/Chromium are not installed locally. To verify visually on your Mac, reload the rebuilt extension in Safari and open `http://localhost:3000` (Plan & Record) beside TradingView (`⌥⇧P`).
