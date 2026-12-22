# Edgebook Daily Note — Execution Plan

## Phase 0: Setup & Backup
- [x] Verify git status and commit backup on a new branch before coding (`backup/pre-daily-note` @ `f2e048b`, working on `feat/daily-note`)

## Phase 1: Deep Research (`DAILY_NOTE_RESEARCH.md`)
- [x] Research trading journal products (TradeZella, Edgewonk, TraderSync, Tradervue, TradesViz, StonkJournal)
- [x] Research trader psychology & behaviour papers (Lo, Repin & Steenbarger 2005; Fenton-O'Creevy et al. 2011; Odean 1998; overtrading, revenge trading, implementation intentions, deliberate practice)
- [x] Research Apple Human Interface Guidelines (motion, popovers, sheets, feedback, accessibility)
- [x] Synthesize and write `DAILY_NOTE_RESEARCH.md` (comparison table, verified sources, Build/Later/Reject tags, 5 core questions, final field list)

## Phase 2: App Audit
- [x] Audit theme tokens, typography, radii, icons, and shared UI primitives
- [x] Audit data model (`types.ts`, `store.ts`, `storage.ts`, `dayLogs`, `dailyPlans`, `entries`)
- [x] Audit Plan stage, Trade log, Lessons page (`Daily note` button), and Drive + local cache sync
- [x] Document auto-fill mapping (never ask user to re-type known app data)

## Phase 3: Build Daily Note
- [x] Design & extend data model for Daily Note (Drive + IndexedDB offline-first autosave)
- [x] Build Daily Note insights engine (`src/lib/daily-note-insights.ts`)
- [x] Build Daily Note sheet triggered from `Journal > Lessons` ("Daily note" button)
- [x] Implement Week Strip (profit/loss/no-trade/empty dots + hover/tap/focus popover)
- [x] Implement sliding segmented control (Before | Review | Insights)
- [x] Implement **Before** stage: Ready (calm–charged 1–5, sleep, focus), locked Plan preview, Tomorrow's "If ___, then ___" carry-over, Before Mind
- [x] Implement **Review** stage: Plan vs Actual (auto-filled bias, SMT, liquidity, PD array, Right/Partly/Wrong verdict, timestamped changes), Stats + interactive intraday P&L curve (hover point previews trade), editable Rules chips, Mind (before/after emotion + intensity 1–5), editable Mistakes linked to trades with cost, Missed setup (time, reason chip, optional chart), Tomorrow ("If ___, then ___")
- [x] Implement **Insights** tab: Rule-kept vs broken avg R, Mistake frequency & cost, Emotion intensity vs result, Bias accuracy vs execution, Weekly summary (best habit, biggest leak, one focus), sample sizes & `< 10 days` guard ("Not enough data", "linked with")
- [x] Ensure reduced motion, hide-P&L eye toggle, autosave "Saved" tick, missing data "–", dark & light modes, keyboard accessibility
- [x] Run `npm run typecheck` and unit/smoke verification

## Phase 4: Live Safari Verification Loop
- [x] Open app in Safari with isolated test data (`?dn_demo=1`, never touching real trades)
- [x] Screenshot every state (Before, Review, Insights, dark/light, narrow 430×812 viewport, no-trade day, many-trade day, missing Plan, popovers, hide-P&L toggle, autosave Saved tick, Escape/keyboard navigation, reload)
- [x] Critique as designer & tired end-of-day trader, fix issues across 3 passes until Pass 3 found zero visual/functional defects

## Phase 5: Final Report
- [x] Deliver concise final report (changes, key research decisions, screenshots, any caveats)
