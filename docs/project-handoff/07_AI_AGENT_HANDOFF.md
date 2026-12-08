# AI Agent Onboarding & Handoff Guide

Read this document first before taking any action in `/Users/nandigamkanakeswararao/pictures/ox-test`.

---

## 1. Current Situation in One Minute

- **Repository:** EdgeBook (`/Users/nandigamkanakeswararao/pictures/ox-test`), a Next.js 15 / React 19 / Tailwind CSS v4 / Zustand / Tiptap / Lightweight-Charts trading journal, prop-firm risk hub, AI assistant (Minato), and backtesting replay workspace.
- **Current Milestone:** **Step 1 of an 8-step Inklyn-inspired upgrade is complete and verified cleanly with automated checks** (`tsc --noEmit`, `next build`, and 40 unit test modules excluding 1 pre-existing unrelated backtesting failure). **Manual browser verification by the project owner is still pending.**
- **Your Immediate Mandate:** Wait for the user's manual Step 1 verification findings (or assist cleanly with fixes if they report any). Do **not** jump ahead to Step 2 uninvited, and do **not** run any Git commit/push/deploy commands.

---

## 2. Recommended First Reads (In Order)

1. `docs/project-handoff/03_PRODUCT_DECISIONS.md` — Non-negotiable product choices, UI invariants, timezone policy, and strict Git ban.
2. `docs/project-handoff/04_ARCHITECTURE_AND_IMPLEMENTATION.md` — Exact map of prop engines (`prop-presets.ts`, `prop-rules.ts`, `drawdown.ts`, `fee-ledger.ts`), global state (`store.ts`, `storage.ts`), shell navigation (`nav.tsx`, `account-switcher.tsx`), and Trading Lab (`lab/page.tsx`).
3. `docs/project-handoff/05_STEP_1_IMPLEMENTATION_REPORT.md` — What changed, exact verification results, and pre-existing baseline failures.
4. `docs/project-handoff/06_ROADMAP_AND_NEXT_STEPS.md` — Open NY source-timestamp audit and Steps 2–8 roadmap.
5. Key source files before editing UI/state:
   - `src/app/globals.css` & `src/app/layout.tsx` (Obsidian `#0b0b0e` + Warm Paper `#f7f4ee` palette & `@fontsource` fonts)
   - `src/lib/types.ts` & `src/lib/store.ts`
   - `src/lib/tz.ts`
   - `src/components/shell/nav.tsx`
   - `docs/MIND-ENGINE.md` (if touching Minato)

---

## 3. Hard Guardrails (Never Violate)

1. **STRICT GIT & DEPLOYMENT BAN:** NEVER execute `git commit`, `git push`, branch publishing, external uploads, or deployments unless the user gives explicit authorization in that exact turn. The user handles all Git and deploy operations personally.
2. **PRESERVE PRE-EXISTING BACKTESTING WIP:** The local working tree already had uncommitted work before Step 1 in:
   - `src/components/backtesting/*`
   - `src/components/lab/backtesting.tsx`
   - `src/lib/backtesting/*`
   - `tests/backtesting/drawings.test.ts`
   - `tests/backtesting/session-persistence.test.ts`
   Never revert, overwrite, or attribute these files to Step 1. Keep Backtesting (`/backtesting`, `/backtesting/create`, `/backtesting/session`) independent of Trading Lab, positioned right after Trading Lab and before Friends in the desktop sidebar, with mobile `BottomTabs` untouched (`Home`, `Feed`, `+`, `Journal`, `Practise`).
3. **DO NOT RUSH TO STEP 2:** Only resolve Step 1 feedback / the NY source-timezone audit until the user explicitly asks to design and implement Step 2.
4. **COLLABORATE BEFORE DESIGNING:** Before implementing any upcoming step (2–8), inspect target files, present navigation/layout/architecture proposals clearly, highlight trade-offs, and ask explicit questions instead of assuming missing requirements.
5. **THEME & FONT FIDELITY:** Adapt Inklyn's interaction smoothness, rounded glass surfaces, spacing, and verified rule math—NEVER replace EdgeBook's Obsidian (`#0b0b0e` + `#d8b36a`) or Warm Paper (`#f7f4ee` + `#8c6d2e`) palettes or its `Inter` / `Instrument Serif` / `JetBrains Mono` typography.
6. **DATA & RULE INVARIANTS:**
   - **All Accounts (`primaryChallengeId === null`):** Aggregate trades/P&L across Home/Journal/Calendar, label Settings starting equity clearly, and NEVER combine individual account balances, floors, daily loss limits, or health scores into a single fake balance.
   - **Untagged Historical Trades:** Stay visible in `All Accounts` ONLY; never auto-tag them; allow manual assignment via `Move to account`.
   - **Payout Balance Rules:** Keep `payoutsLowerDrawdownBalance` plan-specific (`false` only where verified plan rules keep payouts in gross profit such as TradeDay Quick Pay Funded, with manual override).
   - **Canonical Timezone:** `America/New_York` is the single trading timezone. Verify that manual timestamps typed in non-NY user timezones (e.g., `7:30 PM IST`) convert `source TZ -> UTC instant -> America/New_York`, without shifting pure calendar dates or double-converting.

---

## 4. Verification Commands & Known Baseline Caveats

Run checks locally after any edit:

```bash
# 1. TypeScript check
npm run typecheck

# 2. Production build (outside workspace sandbox if webpack stats ~/package.json)
npm run build

# 3. Prop engine & NY timezone unit tests
node --experimental-strip-types --import ./tests/_alias-loader.mjs --no-warnings tests/journal/prop-engine.test.ts
```

**Known Repository Baseline Notes:**
- `npm run lint` (`next lint`) is not pre-configured as a non-interactive script; Next's ESLint check executes during `npm run build`.
- Running the aggregate `npm test` runner (`tests/run-all.ts`) currently fails on **1 pre-existing test** unrelated to Step 1: `tests/backtesting/drawings.test.ts:77` (`AssertionError [ERR_ASSERTION]: temp measure drawings do not pollute undo history`, `3 !== 4`). Run targeted suite files individually or check that no *new* failures appear beyond that pre-existing backtesting assertion.
