# Step 1 Implementation & Verification Report

**Status:** Implementation Complete — **Manual Browser Verification Pending**  
**Scope:** Navigation & Active Account Switcher, Trading Lab Spatial Redesign, Prop Firm Engine (22 firms / 825 plans), Accounts & Fee Tracker, Global Account Scope & Untagged Trade Handling, New York Display/Rollover Helpers.

---

## 1. Files Created in Step 1 (8 Files)

1. `src/lib/prop-presets.ts` — `PROP_FIRMS` (22 firms), `PROP_PRESETS` (825 verified presets), `presetById`, `presetsForFirm`, `challengePatchFromPreset`.
2. `src/lib/prop-rules.ts` — `payoutsForChallenge`, `feesForChallenge`, `groupTradesBySession`, `computeDailyLossStatus`, `computeConsistency`, `computeSessionDaysProgress`, `buildAccountEvaluation`, `sortAccountsByProximity`.
3. `src/lib/fee-ledger.ts` — `FEE_KIND_LABELS`, `computeFeeLedgerSummary`, `computeUpcomingRenewals`, `exportFeeLedgerCsv`, `renewalStatusLabel`.
4. `src/components/shell/account-switcher.tsx` — `AccountSwitcher` (`"sidebar" | "rail" | "mobile-pill" | "menu"`), frosted glass popover, `All | Funded | Evals | Archived` filters, `/` shortcut (`queueMicrotask` deference), proximity sort, `>= 80%` drawdown warning highlight, `All accounts` row, `Manage all accounts` + `+ New`.
5. `src/components/lab/accounts-view.tsx` — `AccountsView` (Cards/List toggle, `All | Funded | Eval | At risk | Breached | Archived` filters, proximity/newest/balance/pnl sorting, rule telemetry, fees/payouts/net footer).
6. `src/components/lab/fee-tracker-view.tsx` — `FeeTrackerView` (Prop Net hero, SVG step crossover chart highlighting `breakEvenDate`, 4 insight tiles, `Renewing soon` 1-tap actions, `By account` rollup, searchable/filterable ledger, CSV export).
7. `src/components/lab/fee-entry-modal.tsx` — `FeeEntryModal` (`eval_fee`, `reset`, `activation`, `subscription`, `payout`, `other_refund` with firm payout-date guidance).
8. `tests/journal/prop-engine.test.ts` — Unit test suite for NY DST & Futures/CFD/Calendar session clocks, 22 firms / 825 presets, drawdown + payout chronology + TradeDay Quick Pay gross-profit rule, Tradeify dynamic DLL tiers + payout reset, consistency threshold edge cases, global scoping & untagged trade isolation, and Fee Tracker math/CSV export.

---

## 2. Files Modified in Step 1 (31 Files)

- **Core Logic, Types & Sync:** `src/lib/types.ts`, `src/lib/tz.ts`, `src/lib/format.ts`, `src/lib/drawdown.ts`, `src/lib/challenges.ts`, `src/lib/stats.ts`, `src/lib/store.ts`, `src/lib/services/storage.ts`, `src/lib/seed.ts`, `src/lib/weekly.ts`, `src/lib/review/period.ts`, `src/lib/minato/actions.ts`
- **Navigation, Pages & UI:** `src/components/shell/nav.tsx`, `src/app/(workspace)/dashboard/page.tsx`, `src/components/dashboard/performance.tsx`, `src/app/(workspace)/journal/page.tsx`, `src/components/journal/move-to-challenge.tsx`, `src/components/journal/journal-model.ts`, `src/app/(workspace)/lab/page.tsx`, `src/app/(workspace)/backtesting/page.tsx`, `src/app/(workspace)/backtesting/create/page.tsx`, `src/app/(workspace)/backtesting/session/page.tsx`, `src/components/lab/lab.css`, `src/components/lab/lab-model.ts`, `src/components/lab/lab-overlays.tsx`, `src/components/lab/overview.tsx`, `src/components/lab/challenge-form.tsx`, `src/components/lab/challenge-sheet.tsx`, `src/components/calendar/calendar-view.tsx`, `src/components/charts/equity-curve.tsx`, `src/components/ai/minato.tsx`, `src/components/matrix/game-modes.tsx`, `src/components/matrix/weekend-boss.tsx`, `src/components/lessons/format.ts`, `src/components/lessons/writer.tsx`, `tests/run-all.ts`

### Important Git Tree Note: Pre-Existing Uncommitted Files (Preserve As-Is)
Before Step 1 work began, the user's working tree already contained unrelated modifications in:
- `src/components/backtesting/*`
- `src/components/lab/backtesting.tsx`
- `src/lib/backtesting/*`
- `tests/backtesting/drawings.test.ts`
- `tests/backtesting/session-persistence.test.ts`

Do **not** treat those files as Step 1 edits and do **not** revert or modify them during subsequent work unless explicitly asked.

---

## 3. Automated Verification Results (Observed After Step 1 Edits)

| Check | Command / Mechanism | Result & Exact Scope |
| --- | --- | --- |
| **TypeScript Check** | `npm run typecheck` (`tsc --noEmit`) | **Passed** — 0 errors |
| **Production Build** | `npm run build` (`next build`, run unsandboxed because webpack/browserslist stats `~/package.json`) | **Passed in 56s** — `Compiled successfully in 10.1s`, ESLint & type checks valid, `Generating static pages (29/29)` (`/backtesting` 3.9 kB, `/lab` 14 kB, `/dashboard` 11.3 kB, `/journal` 16.6 kB) |
| **Standalone Lint** | `npm run lint` (`next lint`) | **Not configured** in repo (prompts interactively for Strict/Base/Cancel; cancelled; lint ran inside `next build` instead) |
| **New Step 1 Suite** | `node --experimental-strip-types --import ./tests/_alias-loader.mjs --no-warnings tests/journal/prop-engine.test.ts` | **Passed** (`prop-engine.test.ts ok`) |
| **Full `npm test` Runner** | `tests/run-all.ts` | **1 pre-existing failure** at `tests/backtesting/drawings.test.ts:77` (`AssertionError [ERR_ASSERTION]: temp measure drawings do not pollute undo history`, `3 !== 4`) |
| **Individual Test Modules** | Executed individually via `node --experimental-strip-types --import ./tests/_alias-loader.mjs --no-warnings` | **All 39 other modules passed (exit code 0)**: Journal (`weekly-review`, `tagging` 34/34 golden, `outlook`, `plan-intervention`, `quick-plan-sync`, `safari-blank-window`, `stop-trail`, `export-zip`, `remove-screen-recording`, `prop-engine`); `csv-import` (62/62); Minato (`mind-engine` 86, `evals` 25/25, `format` 13, `lane` 52, `brain2` 97, `agent` 185, `resilience` 58, `intelligence-engine` 71); Matrix (`progression`); Practice (`coach`, `consistency`, `game`, `ict-lab`, `pacing`, `xp`, `focus`); Friends (`state` 18/18, `comments`); Feed (`31/31`); Backtesting (`mobile-utils` 15/15, `order-engine`, `replay-trading`, `session-persistence`, `journal-replay`, `lse-client`, `full-year-and-updates`, `multi-chart-and-tf`, `indicators`) |

---

## 4. Open / Pending Verification Items

1. **Manual Browser Verification (User-Owned):**
   - Both themes: Obsidian (dark) and Warm Paper (light)
   - Desktop, tablet rail, and mobile (`MobileTopBar` compact pill, `MenuSheet`, unchanged `BottomTabs`)
   - Active Account Switcher (`/` shortcut, filters, proximity sorting, >= 80% warning highlight, All Accounts vs scoped account)
   - Untagged historical trade isolation (`All Accounts` only + `Move to account`)
   - Trading Lab full-viewport Command Centre scroll-blur transition into Spatial Hub + floating glass capsule navigation
   - AccountsView cards/list & FeeTrackerView break-even chart / renewals / CSV export
   - Independent Backtesting navigation & routes (`/backtesting`, `/backtesting/create`, `/backtesting/session`)
2. **NY Source-Timezone Input Audit (Before Step 2):**
   - Audit manual trade/plan entry forms (`entry-form-modal.tsx`, `plan-trade-flow.tsx`, and any manual timestamp pickers) to ensure user-entered local timestamps (e.g., `7:30 PM IST`) convert cleanly from true source timezone -> canonical UTC instant -> `America/New_York` without label-swapping or double-conversion.
