# Multi-Firm Live Data, Sizing Assistant & Mobile Layout — Master Plan

**Branch:** `feat/copytrader-multi-firm`
**Repo:** `/Users/nandigamkanakeswararao/ox-test`
**Last Updated:** 2026-12-10
**Current Phase:** Phase L (Firm Logos) DONE. Next: Phase 2 (Manual Account Panel, Dev-Origin Toggle & Gated Read-Only Research/Adapters). Phase T & Phase 1 DONE. Phases 5 & 6 CANCELLED (Decision 10).

## HARD SAFETY RULES

- NEVER click Buy, Sell, Long, Short, Submit, Confirm, Close, Cancel, Reduce or any order-affecting control on a REAL firm site (My Funded Perps, Vest Markets, Tradeify Perps, or any other). Real firm sites are READ-ONLY: inspect the DOM, read values, take screenshots. Do not type into their order forms either.
- All execution testing runs against MOCK firm pages that you build (static replicas of each firm's order ticket, positions table and account panel, using the same labels and structure). Real-money orders are only ever placed by me, manually, at minimum size, after I approve.
- Do not store, log or transmit credentials, session tokens, cookies or account numbers. Do not call or replay private/undocumented firm APIs with captured tokens. Only use what the page shows in the tab I am logged into. Keep account IDs out of committed files and screenshots you save to the repo (blur or crop them).
- Execution features default to OFF and DRY-RUN. Any live mode must be explicitly armed by me, per firm, with a kill switch.
- If a macOS or browser approval prompt blocks computer use, STOP and tell me exactly what to approve. Never substitute code review for visual proof.
- If anything seems to risk a real order or real data loss, stop and ask.

## LOOP PROTOCOL

1. Write the phase checklist and exit criteria in PLAN.md.
2. Implement the smallest working slice.
3. Test LIVE with computer use in Safari first and Brave second. Save screenshots to docs/copytrader/evidence/phaseN/.
4. List every defect you find: layout, data, timing, edge case, console error.
5. Fix them and re-test. Repeat until all exit criteria pass.
6. Then run one EXPLORATORY pass: deliberately try to break it (resize, empty and loaded states, slow network, offline, logged out, DOM changes, odd data) and log new defects. Fix those and re-test.
7. Maximum 3 full loops per phase. If it still fails, mark it BLOCKED with details and ask me.
8. Run typecheck and tests. Update PLAN.md, commit, then STOP and report: what changed, evidence, what I should check by hand, and the next phase's plan. Wait for my "go".

## WORKING RULES

- One phase per session. At the start of every session read this file, then report: current phase, what is done, what is blocked, next 3 actions.
- Commit hygiene: stage only the files you changed, by path. Never `git add -A`. My repo has unrelated uncommitted work. If you must touch a file that has unrelated uncommitted changes, ask me first.
- Desktop regression guard: shared components (modal.tsx, flow-ui.tsx, nav.tsx, entry-detail-modal.tsx and others) also render on desktop. Make mobile changes mobile-first or with max-width breakpoints so desktop is NOT altered. Compare BEFORE/AFTER at 1440x900 and 1024x768 for the Plan & Record flow, dashboard and journal. Any desktop difference counts as a defect.
- Back up journal data (dated folder under backups/) before any phase that touches storage, and verify trade and plan counts before and after. Saved data must stay backward compatible and old entries must keep opening.
- Tests must NOT leave test data in my Drive journal.json. Confirm by diff at the end.

## DECISIONS MADE

1. Folder permissions (2026-12-10): file-write and shell access only for `/Users/nandigamkanakeswararao/ox-test`. Never access anything outside this repo.
2. Dev-origin toggle: approved. The production `./install.sh` must NOT include the localhost host permission. Only `./install.sh --dev` may include `http://localhost:3000/*`, and the dev build shows a "DEV · localhost:3000" pill.
3. Tradeify Perps is PERMANENTLY READ-ONLY. No execution code for Tradeify may exist in the build (no submit, no fillTicket), not even behind a flag. No Tradeify mock execution harness. Only I can reverse this, in writing, after reading their official terms.
4. Phase 1 testing: local dev in Safari Responsive Design Mode (375x667, 393x852, 430x932, 360x800, plus landscape) AND a real phone (Vercel preview or same-Wi-Fi LAN) for safe areas and the on-screen keyboard.
5. Journal day key: keep America/New_York midnight (todayKey()) with a configurable reset hour. Each firm's own daily-limit reset time is stored separately, read from its UI, and never used as the journal day.
6. Phases 5 and 6 (execution) are ON HOLD (superseded by Decision 10: CANCELLED for DOM-driven order entry). Phase 4 is a SIZING ASSISTANT: I enter orders manually.
7. Loss ladder (Phase 4): risk halves after each losing trade of the day (e.g. $2, $1, $0.50) down to the firm's minimum size. Never round up to the minimum size: block and tell me.
8. Execution eligibility gate: a firm may get order-placing features ONLY if its OFFICIAL terms explicitly allow it (or its support confirms in writing) AND I approve in this file. Unclear or silent = NOT allowed. Every other firm stays READ-ONLY (live data, journaling, sizing).
9. Firm logos on challenges/accounts in the journal (Phase L). Logos come only from files I provide or the firm's official brand kit. No scraping, no hotlinking. Fallback is an initials badge.
10. No firm is execution-eligible (2026-12-10). Phases 5 and 6 are CANCELLED for DOM-driven order entry on all three firms. Only firm-native multi-account features are compliant, and none works across firms.
11. Data-reading gate (2026-12-10). The terms contain scraping clauses (MFP Sec 8, Tradeify Terms 11.2, Vest Sec 5 and 9). Added `dataReadApproved` (default `false`) per firm in `config/firms.config.ts`. A DOM read adapter may be built for a firm ONLY after I set that flag in writing. Until then every firm uses MANUAL INPUT.

## PHASE 0 AUDIT SUMMARY (DONE)

### What the extension reads from TradingView and how
- tv-page-bridge.js (world MAIN, document_start): taps fetch, XHR and WebSocket (qsd live quotes) for broker/paper order, position and execution data; probes React fiber and broker stores for positions(), orders(), executions(); reads chart model and converts pixels to prices with coordinateToPrice().
- tradingview-overlay.js: scrapes header symbol, OHLC legend, bottom-panel tables, chart pills and execution toasts using MutationObservers, a 1000ms poll and a 450ms SL/TP drag-settle debounce.
- Captured fields: instrument, side, entry/exit price, SL/TP (SL trail history via src/lib/stop-trail.ts), quantity, timestamps, holding time, realized/unrealized PnL, MFE/MAE, partial exits.
- Gap: FUTURES_PT_VAL / FUTURES_TICK only cover CME futures, not perpetuals (NAS100-USD, NAS100-PERP, BTC/USD).

### Extension to app bridge and storage
- Session: edgebook-sync.js and background.js mint an HMAC-sealed Bearer token from /api/embed/session. src/lib/embed-bridge.ts reads #eb_token on /embed/plan-trade and strips it with history.replaceState, to get around Safari ITP and Brave Shields cookie blocking.
- Storage (src/lib/services/storage.ts): offline-first GoogleDriveDataStore, with a localStorage mirror (under 1.8 MB) and IndexedDB, then a queued PUT /api/drive/data (4 MB cap, 3 retries, version 2, per-entity tombstones, mergeJournalPayloads).
- Journal day key: todayKey() in src/lib/format.ts (America/New_York).

### Safari vs Brave
- Safari: safari-extension/install.sh builds a signed .app via xcodebuild; needs Develop > Allow Unsigned Extensions after every Safari restart; no offscreen or tabCapture.
- Brave: loads safari-extension/extension/ unpacked as an MV3 extension.

### Architecture (manual inputs + gated read-only + sizing assistant)
- Background hub: tab registry and health, message routing.
- TradingView leader: normalized trade, plan and SL-trail events.
- Manual per-firm account panel (Phase 2a): equity, daily loss remaining, max drawdown remaining (trailing/static), last-updated timestamp, stale-data warning.
- Gated read-only adapters (Decision 11): OFF by default behind `dataReadApproved: false` in `config/firms.config.ts`. Tradeify Perps permanently manual-only (zero DOM adapter, zero execution code).
- Per-firm instrument table: symbol mapping, contract value, lot step, min size, leverage and news-time leverage caps.

## FIRM RULES (verified OFFICIAL in Phase T on 2026-12-10; full audit in docs/copytrader/FIRM_TERMS.md)

### My Funded Perps (`Funding Perpetuals Holdings, Inc., d/b/a MyFundedPerpetuals`)
- **Gates:** `executionEligible: false`, `readOnly: true`, `dataReadApproved: false` (manual input; official Developer API read-only endpoints are research-only until written support confirmation on personal Developer API key).
- `[OFFICIAL]` Copy trading & automation: same-owner native copy trading allowed (`https://docs.myfundedperpetuals.com/guides/copy-trading-guide`); external copy trading/mirroring prohibited except Approved API Partners; scraping outside documented interfaces and abusive bots/scripts prohibited (`https://myfundedperpetuals.com/terms`, Sec 4 & 8, updated 2026-12-08). Official Beta REST Developer API exists (`https://docs.myfundedperpetuals.com/trading-policy`), but personal self-use without Approved API Partner status is unconfirmed.
- `[OFFICIAL]` Hedging & accounts: multiple Challenge/Funded accounts allowed under one login; cross-account hedging/mirroring prohibited (`https://myfundedperpetuals.com/terms`, Sec 4 & 8).
- `[OFFICIAL]` News: fills within 2 minutes before to 2 minutes after restricted news are flagged on funded accounts; profits can be removed during payout review (`https://docs.myfundedperpetuals.com/guides/challenges-and-rules`).
- `[OFFICIAL]` Drawdown & reset: checked continuously on equity midpoint (a momentary touch counts — include unrealized PnL + safety factor); daily loss resets midnight America/New_York; no minimum hold time stated. Dormancy: 30 days evaluation / 7 days funded (`https://myfundedperpetuals.com/terms`, Sec 5).

### Vest Markets (`Vest Labs Inc.`)
- **Gates:** `executionEligible: false`, `readOnly: true`, `dataReadApproved: false` (manual input; fixture-based DOM read adapter stays off until approved in writing).
- `[OFFICIAL]` API & third-party tools: API trading is NOT available on Evaluation, Live Funded, or Instant Accounts (`https://next.vestmarkets.com/faq`, `https://docs.vestmarkets.com/vest-capital/overview`). Prop Terms Sec 9 lists browser extensions/bots/scripts/copiers as Third-Party Tools at own risk without explicitly permitting automated order entry (`https://next.vestmarkets.com/prop-terms-of-service`, updated 2026-12-08). Native Multi-Account Trading supports up to 10 own Vest accounts (`https://docs.vestmarkets.com/trading/multi-account-trading`).
- `[OFFICIAL]` Hedging & accounts: max 10 Funded / 100 Evaluation accounts per user; opposite positions across own accounts allowed; self-matching results in permanent ban (`https://next.vestmarkets.com/prop-terms-of-service`, Sec 5; `https://next.vestmarkets.com/faq`).
- `[OFFICIAL]` News & TLL: news trading allowed, subject to Temporary Leverage Limits (5x index perps/FX, 3x gold/silver, 1x single stocks) 5 min before to 1 min after NFP/CPI/PPI/FOMC/NVIDIA/earnings and weekends from Fri 4:10 PM ET (`https://next.vestmarkets.com/faq`, `https://docs.vestmarkets.com/trading/temporary-leverage-limits-tll`).
- `[OFFICIAL]` Scalping & HFT allowed; no consistency rule (`https://next.vestmarkets.com/faq`).

### Tradeify Perps (`Tradeify FX LLC` — PERMANENTLY READ-ONLY & MANUAL INPUT ONLY)
- **Gates:** `executionEligible: false`, `readOnly: true`, `permanentlyReadOnly: true`, `dataReadApproved: false` (no execution code, no DOM reading, no adapter).
- `[OFFICIAL]` Automation & copy trading: bots, scripts, and other automated tools to place or manage trades are explicitly prohibited; only the Platform's own copy-trading feature between own accounts is allowed (`https://www.tradeifyperps.co/funded-trader-agreement`, Annex A Sec A.17.1–A.17.2, updated 2026-12-04). Undocumented APIs (FTA Sec 6.2(d)) and scraping/reverse engineering (`https://www.tradeifyperps.co/terms`, Sec 11.2, updated 2026-11-20) are prohibited.
- `[OFFICIAL]` Hedging & accounts: one login per household; Opposing Positions prohibited across single account, multiple Tradeify accounts, or external accounts (FTA Sec 9.6 & Annex A Sec A.13.1, A.14).
- `[OFFICIAL]` News: allowed (no breach/profit removal), with automatic 5x News Leverage Limit 10 min before to 10 min after red-folder ForexFactory high-impact events and 30 min before/after exact company earnings (FTA Annex A Sec A.11).
- `[OFFICIAL]` Minimum hold (Microscalping): 50% or more of account profit must come from trades held longer than 10 seconds (FTA Annex A Sec A.16).

## PHASES (order: T [DONE], 1 [DONE], L [DONE], 2 [NEXT], 3, 4, 7; 5–6 CANCELLED)

### PHASE 0: Audit and plan: DONE

### PHASE 1: Mobile layout pass (journal app only, layout-only): DONE (2026-12-10, pending real-phone verification)
Constraint: layout-only CSS/JSX. No business logic or data schema changes. Desktop must not change (see Working Rules).

Screen inventory, ranked by use:
1. Plan & Record flow (plan-trade-flow.tsx, flow-ui.tsx, daily-bias-panel.tsx, entry-form-modal.tsx, entry-detail-modal.tsx, stop-trail-card.tsx, src/app/embed/plan-trade/page.tsx)
2. Global shell and navigation (layout.tsx, (workspace)/layout.tsx, nav.tsx, account-switcher.tsx)
3. Dashboard
4. Trade log / journal (journal page, journal-toolbar, journal-views, days-strip, plans-list, entry-card)
5. Calendar and progress
6. Settings
7. Secondary screens (review, compare, lessons, practice, backtesting, lab, challenges, minato, login)

Git status at last check:
- Clean target files (safe to edit and commit by path): src/components/ui/modal.tsx, src/components/journal/flow-ui.tsx, src/components/shell/nav.tsx, src/components/journal/entry-detail-modal.tsx, src/app/globals.css, src/app/(workspace)/dashboard/page.tsx, src/app/(workspace)/journal/page.tsx
- Dirty files with unrelated uncommitted changes (do NOT touch without asking): src/app/(workspace)/layout.tsx, src/components/journal/plan-trade-flow.tsx, src/components/shell/account-switcher.tsx, src/app/(workspace)/progress/page.tsx, src/components/settings/panes.tsx, src/components/settings/settings.css

Checklist:
- [x] BEFORE screenshots in Safari Responsive Design Mode at 375x667, 393x852, 430x932, 360x800 and landscape (667x375), plus desktop 1440x900 and 1024x768 (docs/copytrader/evidence/phase1/, email and PnL blurred)
- [x] No horizontal overflow on any ranked screen
- [x] Touch targets at least 44px; text at least 13px on mobile (in clean files: modal.tsx, flow-ui.tsx, nav.tsx, entry-detail-modal.tsx, journal/page.tsx)
- [x] iOS safe areas (viewport-fit=cover and env(safe-area-inset-*) via --safe-bottom/--safe-left/--safe-right)
- [x] Desktop modals become bottom sheets on mobile with safe-area padding
- [x] Sticky footers, floating journal selection bar, and bottom nav never cover content or inputs
- [x] On-screen keyboard handled with visualViewport in modal.tsx (mobile < 640px only)
- [x] Wide tables/prices and charts resize without clipping on mobile
- [x] Plan & Record flow (focus mode, rail, summary, edit mode) works one-handed (layout-only; dirty file plan-trade-flow.tsx left untouched)
- [x] AFTER screenshots on all viewports; desktop 1440x900 and 1024x768 verified unchanged
- [x] Exploratory pass (all 4 phone widths, landscape, Plan/Record/EntryDetail modals open/close without submitting)
- [x] typecheck (`tsc --noEmit`) and unit tests (`npm test`) green; PLAN.md updated; committed Phase 1 files by path
- [ ] Real-phone check by user (safe areas, iOS Safari on-screen keyboard, tap comfort — see end-of-phase handoff)

Exit: every ranked screen passes on all 4 phone sizes plus landscape; no desktop differences; zero unresolved P0/P1 layout defects.

### PHASE T: Official terms check (research only, no feature code): DONE (2026-12-10)
- [x] Read each firm's OFFICIAL terms in Safari (expanded all accordions): My Funded Perps, Vest Markets, Tradeify Perps
- [x] Classified every topic as ALLOWED / PROHIBITED / UNCLEAR (UNCLEAR = NOT ALLOWED)
- [x] Recorded URL, section heading, page last-updated date, date read (2026-12-10), and <15-word quotes
- [x] Wrote docs/copytrader/FIRM_TERMS.md (matrix, evidence, native alternatives, verdicts, "I could not verify", draft support emails)
- [x] Created config/firms.config.ts with executionEligible: false, readOnly: true, dataReadApproved: false, approvedByUserAt: null
- [x] Reported to user; Decisions 10 and 11 recorded.

### PHASE L: Firm logos on challenges in the journal: DONE (2026-12-10)
- [x] Optional, backward-compatible firmId/logo field on challenges/accounts; non-destructive, idempotent migration (`src/lib/firm-logos.ts`); backed up to `backups/2026-12-10-phaseL/drive-journal.json` (5 challenges, 18 trades, 56 plans — verified unchanged after live checks)
- [x] Presets: My Funded Perps, Vest Markets, Tradeify Perps, Other/custom (`validateCustomLogoFile` 256 KB cap, local-only `isSafeLocalLogoSrc`)
- [x] Logo sources: `public/firm-logos/` checked (0 files present; `public/firm-logos/README.md` added). Strict local-only resolution (no scraping, no hotlinking; initials badges for all firms until approved files are dropped in `public/firm-logos/`)
- [x] Wired `<FirmBadge>` (20px inline / 28px lists / 40px cards, dark & light variants, alt text, `shrink-0` stable layout, `truncate` for long names) into clean files: `accounts-view.tsx`, `challenges.tsx`, `challenge-sheet.tsx`, `entry-card.tsx`, `entry-detail-modal.tsx`, `journal-views.tsx`, `move-to-challenge.tsx`, `flow-ui.tsx` (dirty files `account-switcher.tsx`, `plan-trade-flow.tsx`, `firm-logo.tsx` left untouched)
- [x] Live Safari verification against running dev server (`localhost:3000` / `localhost:3001`) with balance privacy ON across desktop `1440x900` (dark & light, Archived legacy challenges without `firmId`, `ChallengeSheet`, `EntryDetailModal`, `/journal` list & grid) and mobile Responsive Design Mode (`375x667`, `360x800`, `393x800`); caught and fixed missing `FirmBadge` in `journal-views.tsx` (`TradeRow` & `TradeTile`); 9 redacted evidence PNGs saved in `docs/copytrader/evidence/phaseL/`
- [x] Unit tests (`tests/journal/firm-logos.test.ts` registered in `tests/run-all.ts`) and `tsc --noEmit` green; committed by explicit file path

### PHASE 2: Manual account panel, dev-origin toggle & gated read-only research/adapters (REWRITTEN per Decision 11): TODO
- [ ] `./install.sh --dev` flag (only the dev build includes localhost and shows the DEV pill; production stays locked)
- [ ] **2a — Manual account panel per firm:** user enters equity, daily loss remaining, max drawdown remaining (and trailing vs static), saved for the journal day, with a visible "last updated" timestamp and a stale-data warning
- [ ] **2b — My Funded Perps (research only):** document which official Developer API endpoints could provide read-only account and trading-policy data (`GET /v1/accounts`, `GET /v1/accounts/{account_id}/trading-policy`, etc.). Do NOT build until user has written confirmation from support
- [ ] **2c — Vest Markets (gated):** optional fixture-based DOM read adapter may be built behind `dataReadApproved` in `config/firms.config.ts`; stays OFF until user approves in writing
- [ ] **2d — Tradeify Perps:** manual input ONLY. No DOM reading and no adapter
- [ ] Unit tests for manual account persistence, stale-data warnings, and `dataReadApproved` gate enforcement

### PHASE 3: Day plan persistence, auto trade journal, rule-aware tags: TODO
- [ ] Back up journal data; verify counts before and after
- [ ] Day plan saved once per journal day and pre-filled all day
- [ ] Auto-log trade #N with the time gap since the previous trade and a "re-entry after SL" tag; idempotent, no duplicates on reload
- [ ] Configurable journal-day reset hour (America/New_York default)
- [ ] "Within news window" tag using the existing macroCalendar
- [ ] Tradeify metric: share of profit from trades held over 10 seconds (computed from journal data, NOT scraped), with a warning when trending under 50%

### PHASE 4: Risk engine, sizing assistant (manual inputs + TradingView data; no execution): TODO
- [ ] Inputs: Phase 2 manual per-firm account inputs (equity, daily loss remaining, max drawdown remaining, trailing/static) + TradingView trade data (entry, SL, TP, instrument, side)
- [ ] Per-firm instrument table (contract value, lot step, min size, leverage, fees/slippage buffer)
- [ ] After a TradingView trade, show a per-firm card: size, dollar risk, percent of remaining daily and max drawdown, RR, transparent trade quality score with breakdown, and "blocked because..."
- [ ] "Include in sizing" toggles (replace "Copy to")
- [ ] News-window and leverage-cap rules (e.g. Vest Temporary Leverage Limits, Tradeify 5x News Leverage Limit, MFP 2-min news flag)
- [ ] Tradeify 10-second profit-share tracking (computed from journal data, NOT scraped)
- [ ] My Funded Perps: continuous equity drawdown check, so include unrealized PnL and a safety factor
- [ ] Size = risk / (|entry - SL| x contract value), rounded DOWN to the lot step; block (never round up) if below min size or worst case exceeds remaining limits x safety factor
- [ ] LOSS LADDER: settings for ON/OFF, step factor (default 0.5), floor behavior (default BLOCK), reset rule (default reset each journal day; optional step back up one rung after a win). Loss = trade closed below 0R. Risk for trade N = base risk x factor^(losses today), per firm, then through the normal drawdown checks. Show "Trade #2: risk $1.00 (50% ladder after 1 loss)" on the card, warn when the next rung is below minimum size, and log the ladder step on each trade
- [ ] Unit tests: 3 consecutive losses, a win in between, breakeven/partial exits, rung below minimum size, day reset, tiny or zero remaining drawdown, odd lot steps, SL on the wrong side of entry

### PHASES 5 and 6: Execution: CANCELLED (Decision 10)
Cancelled for DOM-driven order entry on all three firms. No firm passed the Phase T execution eligibility gate. Only firm-native multi-account features are compliant, and none works across firms. Any future official-API execution (e.g., My Funded Perps Developer API if support approves in writing) would be a separate, newly scoped proposal.

### PHASE 7: Hardening and final report: TODO
- [ ] Safari and Brave end to end, regression suite, performance and memory checks, final report

## OPEN QUESTIONS / BLOCKERS

1. ~~File-write tools return POLICY_DECISION_DENY~~ RESOLVED (2026-12-10): file-write access inside `/Users/nandigamkanakeswararao/ox-test` is now working.
2. Dev server cannot start in the agent sandbox (EPERM). User runs `npm run dev` in Terminal and agent opens `http://localhost:3000` in Safari.
3. Pending user action (non-blocking for Phase 1): send updated MFP Developer API support email and Vest support email if desired.

## KNOWN BUGS / REMAINING DIRTY-FILE NOTES

- **Fixed in Phase 1 (2026-12-10):** `modal.tsx` (`visualViewport` keyboard lift on `< 640px`, 44px close button, `px-4 sm:px-6` header), `flow-ui.tsx` (`px-4 sm:px-10` sheet body, safe-bottom footer/body, 44px `QuietButton`/`Segmented`/`TimeField`/clear button, `>= 13px` mobile labels/hints/meta), `nav.tsx` (44px `BalancePrivacyToggle`, `13px` `BottomTabs` labels & `MenuSheet` text, tighter mobile top bar spacing), `entry-detail-modal.tsx` (safe-bottom padding, `px-4 sm:px-9`, `40px sm:52px` PnL numeral, 44px Back/unlink/retry controls, `13px` mobile captions), `journal/page.tsx` (44px Trades/Days pill tabs, floating selection bar lifted above `--tabbar-h`).
- **Blocked by dirty file (NOT touched per rule 4):** On 360px–375px screens, the `MobileTopBar` page title (`Home` -> `H...`, `Journal` -> `Jour...`) still truncates because the `AccountSwitcher` pill (`LucidFlex 25K`, ~135px wide) lives in dirty file `src/components/shell/account-switcher.tsx`. Adding a mobile `max-w-[110px]` / `truncate` cap there would resolve it once approved.
- **Note on Balance Privacy:** In `EntryDetailModal`, the trade's realized PnL numeral is not masked by the global balance privacy toggle (blurred in saved evidence screenshots; left unchanged in Phase 1 since it is logic, not layout).

## EVIDENCE

- `docs/copytrader/evidence/phase1/` (22 PNGs — 11 BEFORE + 11 AFTER across `375x667`, `393x852`, `430x932`, `360x800`, `667x375` landscape, `1024x768`, and `1440x900`, covering Dashboard, Plan modal, Record modal, Journal, and EntryDetailModal; sensitive email and PnL blurred).
- `docs/copytrader/evidence/phaseL/` (9 redacted PNGs — desktop `1440x900` dark & light `/lab#accounts`, Archived legacy challenges, `ChallengeSheet`, `EntryDetailModal`, `/journal` list, plus mobile `375x667`, `360x800`, `393x800` dark `/lab#accounts`).
- `docs/copytrader/evidence/terms/` (complete via live Safari audit in `FIRM_TERMS.md`).

## PROGRESS LOG

- 2026-12-10: Phase 0 audit and firm-rules research done. Branch created. Baseline typecheck and tests pass. File-write denied by the agent app, so PLAN.md was saved manually. Phase T, Phase L and the loss ladder added.
- 2026-12-10: Phase T completed live in Safari across My Funded Perps, Vest Markets, and Tradeify Perps. Decisions 10 & 11 recorded (Phases 5–6 cancelled; `dataReadApproved: false` gate added; Phase 2 rewritten to manual inputs + gated research/adapters). File writes verified working; starting Phase 1.
- 2026-12-10: Phase 1 (Mobile Layout Pass) completed in 5 clean files (`modal.tsx`, `flow-ui.tsx`, `nav.tsx`, `entry-detail-modal.tsx`, `journal/page.tsx`) with zero dirty files touched. Captured 22 BEFORE/AFTER Safari Responsive Design Mode screenshots (sensitive email/PnL blurred), confirmed zero desktop regression at 1440x900 & 1024x768, `tsc --noEmit` and `npm test` green.
- 2026-12-10: Applied unstaged mobile-only max-width cap in `account-switcher.tsx` (left unstaged for `git add -p`), committed balance privacy leak fix (`e173eee`), and completed Phase L (Firm Logos on Challenges) with live Safari verification across desktop & mobile (dark & light), fixing missing `FirmBadge` in `journal-views.tsx` caught during live testing. All 9 evidence PNGs redacted, `tsc --noEmit` and `npm test` green.
