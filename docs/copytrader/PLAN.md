# Multi-Firm Live Data, Sizing Assistant & Mobile Layout — Master Plan

**Branch:** `feat/copytrader-multi-firm`
**Repo:** `/Users/nandigamkanakeswararao/ox-test`
**Last Updated:** 2026-12-10
**Current Phase:** Phase 1 (Mobile Layout Pass) is BLOCKED on file-write permission. Phase T (official terms check) is read-only and can run now.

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
6. Phases 5 and 6 (execution) are ON HOLD. Phase 4 is a SIZING ASSISTANT: I enter orders manually.
7. Loss ladder (Phase 4): risk halves after each losing trade of the day (e.g. $2, $1, $0.50) down to the firm's minimum size. Never round up to the minimum size: block and tell me.
8. Execution eligibility gate: a firm may get order-placing features ONLY if its OFFICIAL terms explicitly allow it (or its support confirms in writing) AND I approve in this file. Unclear or silent = NOT allowed. Every other firm stays READ-ONLY (live data, journaling, sizing).
9. Firm logos on challenges/accounts in the journal (Phase L). Logos come only from files I provide or the firm's official brand kit. No scraping, no hotlinking. Fallback is an initials badge.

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

### Architecture (read-only data + sizing assistant)
- Background hub: tab registry and health, message routing.
- TradingView leader: normalized trade, plan and SL-trail events.
- Read-only firm adapters, one content script per firm: readAccount(), readPositions(), readInstrument(), readDailyResetClock(), health(). No fillTicket, submit or modifySL/TP.
- Selector config with fallback chains and a self-diagnostic that turns health red instead of guessing numbers.
- Per-firm instrument table: symbol mapping, contract value, lot step, min size, leverage and news-time leverage caps.

## FIRM RULES (each marked OFFICIAL or THIRD-PARTY/UNVERIFIED; to be re-verified in Phase T)

### My Funded Perps
- [OFFICIAL] News: fills within 2 minutes before/after news are flagged on funded accounts; profit from flagged trades can be removed at payout review. https://docs.myfundedperpetuals.com/guides/challenges-and-rules
- [OFFICIAL] Static drawdown checked continuously on equity; a momentary touch counts. Daily loss resets midnight America/New_York. No minimum hold time stated. Same URL.
- [OFFICIAL] Built-in copier exists. https://docs.myfundedperpetuals.com/guides/troubleshooting-and-faq
- [THIRD-PARTY / UNVERIFIED] Automation allowed only through their documented API; external signal copying and cross-account hedging prohibited; order spacing and rate limits.
- Read myself: https://myfundedperpetuals.com/terms and https://docs.myfundedperpetuals.com/guides/copy-trading-guide

### Vest Markets
- [OFFICIAL] FAQ index https://next.vestmarkets.com/faq (answers need interactive expansion).
- [THIRD-PARTY / UNVERIFIED] No API trading on funded accounts; trading across own accounts allowed but self-matching banned; Temporary Leverage Limits around major news events; third-party bots/copiers reportedly tolerated but unendorsed.
- Read myself: https://next.vestmarkets.com/prop-terms-of-service , https://docs.vestmarkets.com/vest-capital/overview , https://docs.vestmarkets.com/trading/temporary-leverage-limits-tll
- My Vest account currently shows "Get Funded": read-only and fixture-based until it is active.

### Tradeify Perps (PERMANENTLY READ-ONLY)
- [OFFICIAL] Hedging is not allowed. https://help.tradeify.co/en/articles/12268494-common-faqs
- [THIRD-PARTY / UNVERIFIED] Bots, scripts and third-party copiers banned; no API; at least half of profit must come from trades held over 10 seconds; 5x leverage cap during news/weekends; 7-day inactivity rule.
- Read myself: https://tradeifyperps.co , https://help.tradeifyperps.co

## PHASES (suggested order: 1, T, L, 2, 3, 4, 7)

### PHASE 0: Audit and plan: DONE

### PHASE 1: Mobile layout pass (journal app only, layout-only): BLOCKED (file-write permission)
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
- [ ] BEFORE screenshots in Safari Responsive Design Mode at 375x667, 393x852, 430x932, 360x800 and landscape, plus desktop 1440x900 and 1024x768 (docs/copytrader/evidence/phase1/, balances and IDs blurred)
- [ ] No horizontal overflow on any ranked screen
- [ ] Touch targets at least 44px; text at least 13px on mobile
- [ ] iOS safe areas (viewport-fit=cover and env(safe-area-inset-*))
- [ ] Desktop modals become bottom sheets on mobile with safe-area padding
- [ ] Sticky footers and bottom nav never cover content or inputs
- [ ] On-screen keyboard handled with visualViewport
- [ ] Wide tables become stacked cards; charts resize without clipping
- [ ] Plan stage (focus mode, rail, summary, edit mode) works one-handed
- [ ] AFTER screenshots on all viewports; desktop identical to BEFORE
- [ ] One exploratory pass (resize, empty/loaded states, landscape, rapid modal open/close, keyboard shrink)
- [ ] typecheck and tests green; update PLAN.md; commit only Phase 1 files by path; report

Exit: every ranked screen passes on all 4 phone sizes plus landscape; no desktop differences; zero unresolved P0/P1 layout defects.

### PHASE T: Official terms check (research only, no feature code): TODO
- [ ] Read each firm's OFFICIAL terms in Safari (expand all accordions): copy trading, automation, bots, scripts, APIs, third-party tools and browser extensions, hedging and multiple accounts, news and hold-time rules, termination and payout clauses, changes-to-terms clause
- [ ] Classify each topic as ALLOWED (explicit), PROHIBITED (explicit) or UNCLEAR. UNCLEAR counts as NOT ALLOWED
- [ ] Evidence per finding: URL, page date if shown, date read, cropped screenshot in docs/copytrader/evidence/terms/; quote under 15 words, paraphrase the rest
- [ ] Write docs/copytrader/FIRM_TERMS.md (matrix, evidence, firm-provided alternatives, verdict per firm: EXECUTION-ELIGIBLE / READ-ONLY / UNCLEAR-ASK-SUPPORT, and an "I could not verify" list)
- [ ] Draft (do not send) a support email per unclear firm asking whether a personal browser extension that places orders on my own account is permitted, requesting a written answer
- [ ] Create config/firms.config with executionEligible (default false), readOnly (default true), evidence pointers, approvedByUserAt (null). Execution code must check both executionEligible and approvedByUserAt
- [ ] STOP and report. I make the final call. Not legal advice.

### PHASE L: Firm logos on challenges in the journal: TODO
- [ ] Optional, backward-compatible firmId/logo field on challenges/accounts; non-destructive, idempotent migration; back up and verify counts
- [ ] Presets: My Funded Perps, Vest Markets, Tradeify Perps, Other/custom (custom upload, size-capped and resized, stored with the existing image storage and sync logic)
- [ ] Logo sources: only files I provide or the firm's official brand kit. No scraping, no hotlinking. Initials badge until I supply files. Put approved files in public/firm-logos/ and list them
- [ ] Show on challenge cards and list, account switcher, journal entries tied to a challenge, Plan & Record header if it shows the account, and small in the extension's health and sizing panels
- [ ] Rounded-square badge (28px lists, 40px cards), dark and light variants, alt text, stable layout when missing
- [ ] Verify in Safari and Brave at mobile and desktop sizes, dark/light, long names, missing logo, custom upload, old challenges without firmId; tests for the optional field and migration

### PHASE 2: Read-only firm adapters and dev-origin toggle: TODO
- [ ] ./install.sh --dev flag (only the dev build includes localhost and shows the DEV pill; production stays locked)
- [ ] Background hub, tab-health panel, selector config with self-diagnostic
- [ ] Read-only adapters for My Funded Perps, Vest Markets (fixture-based until funded) and Tradeify Perps (zero execution code)
- [ ] Live account equity, daily loss remaining, max drawdown remaining, open positions (instrument, side, size, entry, mark, PnL, SL, TP, opened time, holding time), SL trail count, firm daily-reset clock
- [ ] Sanitized DOM fixtures and adapter tests; health turns red when selectors break
- [ ] Test live in Safari then Brave, strictly read-only on real firm tabs

### PHASE 3: Day plan persistence, auto trade journal, rule-aware tags: TODO
- [ ] Back up journal data; verify counts before and after
- [ ] Day plan saved once per journal day and pre-filled all day
- [ ] Auto-log trade #N with the time gap since the previous trade and a "re-entry after SL" tag; idempotent, no duplicates on reload
- [ ] Configurable journal-day reset hour (America/New_York default)
- [ ] "Within news window" tag using the existing macroCalendar
- [ ] Tradeify metric: share of profit from trades held over 10 seconds, with a warning when trending under 50%

### PHASE 4: Risk engine, sizing assistant (no execution): TODO
- [ ] Per-firm instrument table (contract value, lot step, min size, leverage, fees/slippage buffer)
- [ ] After a TradingView trade, show a per-firm card: size, dollar risk, percent of remaining daily and max drawdown, RR, transparent trade quality score with breakdown, and "blocked because..."
- [ ] "Include in sizing" toggles (replace "Copy to")
- [ ] News-time leverage cap setting (e.g. Vest Temporary Leverage Limits)
- [ ] My Funded Perps: continuous equity drawdown check, so include unrealized PnL and a safety factor
- [ ] Size = risk / (|entry - SL| x contract value), rounded DOWN to the lot step; block (never round up) if below min size or worst case exceeds remaining limits x safety factor
- [ ] LOSS LADDER: settings for ON/OFF, step factor (default 0.5), floor behavior (default BLOCK), reset rule (default reset each journal day; optional step back up one rung after a win). Loss = trade closed below 0R. Risk for trade N = base risk x factor^(losses today), per firm, then through the normal drawdown checks. Show "Trade #2: risk $1.00 (50% ladder after 1 loss)" on the card, warn when the next rung is below minimum size, and log the ladder step on each trade
- [ ] Unit tests: 3 consecutive losses, a win in between, breakeven/partial exits, rung below minimum size, day reset, tiny or zero remaining drawdown, odd lot steps, SL on the wrong side of entry

### PHASES 5 and 6: Execution: ON HOLD
Do not start. Only considered for a firm that passes the execution eligibility gate (Decision 8). Tradeify never. Any future design is separate and must go through mock-harness dry-run first, with a kill switch, idempotency, and my own first real test at minimum size.

### PHASE 7: Hardening and final report: TODO
- [ ] Safari and Brave end to end, regression suite, performance and memory checks, final report

## OPEN QUESTIONS / BLOCKERS

1. File-write tools return POLICY_DECISION_DENY in the agent app. I am fixing app permissions, or switching to a coding agent inside the repo, or using patch handoff.
2. Dev server cannot start in the agent sandbox (EPERM). I run `npm run dev` in my own Terminal and the agent only opens localhost in Safari.
3. Phase T: I will read the official terms myself as well and send the support emails.

## KNOWN BUGS (initial Phase 1 code audit, before live verification)

- modal.tsx and flow-ui.tsx: no visualViewport handling for on-screen keyboard; modal close button is 36px (h-9 w-9).
- nav.tsx: BalancePrivacyToggle is 36px; BottomTabs labels are 10px.
- entry-detail-modal.tsx: px-9 horizontal padding on mobile, 36px Back button, 12.5px captions, no safe-bottom padding on the mobile sheet.
- flow-ui.tsx: SheetFrame mobile body px-7; TimeField is 40px with a 20px clear button; StatStrip/Hint/Label drop to 10.5px-12.5px.

## EVIDENCE

- docs/copytrader/evidence/phase1/ (pending)
- docs/copytrader/evidence/terms/ (pending)

## PROGRESS LOG

- 2026-12-10: Phase 0 audit and firm-rules research done. Branch created. Baseline typecheck and tests pass. File-write denied by the agent app, so PLAN.md was saved manually. Phase T, Phase L and the loss ladder added.