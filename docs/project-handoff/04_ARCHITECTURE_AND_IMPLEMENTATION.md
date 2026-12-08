# Architecture & Step 1 Technical Reference

This document maps the implemented data models, prop-firm calculation engines, state synchronization, UI components, and timezone plumbing inside `/Users/nandigamkanakeswararao/pictures/ox-test`.

---

## 1. File Map (Step 1 Architecture)

### New Modules Created in Step 1
| File | Responsibility |
| --- | --- |
| `src/lib/prop-presets.ts` | Verified catalog: `PROP_FIRMS` (22 firms), `PROP_PRESETS` (825 plan/phase/size presets), `presetById`, `presetsForFirm`, `challengePatchFromPreset` |
| `src/lib/prop-rules.ts` | Prop rule engine: `payoutsForChallenge`, `feesForChallenge`, `groupTradesBySession`, `computeDailyLossStatus`, `computeConsistency`, `computeSessionDaysProgress`, `buildAccountEvaluation`, `sortAccountsByProximity` |
| `src/lib/fee-ledger.ts` | Fee Ledger analytics: `FEE_KIND_LABELS`, `computeFeeLedgerSummary`, `computeUpcomingRenewals`, `exportFeeLedgerCsv`, `renewalStatusLabel` |
| `src/components/shell/account-switcher.tsx` | Multi-variant `AccountSwitcher` (`"sidebar" | "rail" | "mobile-pill" | "menu"`), frosted glass popover, filters, `/` shortcut |
| `src/components/lab/accounts-view.tsx` | `AccountsView`: Cards/List view toggle, status filters, sorting, rule telemetry bars, fees/payouts/net footer |
| `src/components/lab/fee-tracker-view.tsx` | `FeeTrackerView`: Prop Net hero, SVG cumulative step crossover chart (`breakEvenDate`), 4 insight tiles, `Renewing soon`, `By account`, searchable CSV-exportable ledger |
| `src/components/lab/fee-entry-modal.tsx` | `FeeEntryModal`: Add/edit `eval_fee`, `reset`, `activation`, `subscription`, `payout`, `other_refund` with firm payout guidance |
| `tests/journal/prop-engine.test.ts` | Automated unit test suite covering NY timezone/DST, 22 firms/825 presets, drawdown + payout chronology, TradeDay gross-profit exception, Tradeify DLL tiers, consistency, global scope, and Fee Ledger math |

### Core Modules Modified in Step 1
- **Types, Rules & Helpers:** `src/lib/types.ts`, `src/lib/tz.ts`, `src/lib/format.ts`, `src/lib/drawdown.ts`, `src/lib/challenges.ts`, `src/lib/stats.ts`, `src/lib/weekly.ts`, `src/lib/review/period.ts`, `src/lib/seed.ts`, `src/lib/minato/actions.ts`
- **State & Persistence:** `src/lib/store.ts`, `src/lib/services/storage.ts`
- **Shell & Routing:** `src/components/shell/nav.tsx`, `src/app/(workspace)/backtesting/page.tsx`, `src/app/(workspace)/backtesting/create/page.tsx`, `src/app/(workspace)/backtesting/session/page.tsx`
- **Dashboard & Journal & Calendar & Charts:** `src/app/(workspace)/dashboard/page.tsx`, `src/components/dashboard/performance.tsx`, `src/app/(workspace)/journal/page.tsx`, `src/components/journal/journal-model.ts`, `src/components/journal/move-to-challenge.tsx`, `src/components/calendar/calendar-view.tsx`, `src/components/charts/equity-curve.tsx`
- **Trading Lab:** `src/app/(workspace)/lab/page.tsx`, `src/components/lab/lab.css`, `src/components/lab/lab-model.ts`, `src/components/lab/lab-overlays.tsx`, `src/components/lab/overview.tsx`, `src/components/lab/challenge-form.tsx`, `src/components/lab/challenge-sheet.tsx`
- **Connected Consumers Updated for NY Time / Scoping:** `src/components/ai/minato.tsx`, `src/components/matrix/game-modes.tsx`, `src/components/matrix/weekend-boss.tsx`, `src/components/lessons/format.ts`, `src/components/lessons/writer.tsx`, `tests/run-all.ts`

*(Pre-existing uncommitted backtesting edits in `src/components/backtesting/*`, `src/components/lab/backtesting.tsx`, `src/lib/backtesting/*`, `tests/backtesting/drawings.test.ts`, and `tests/backtesting/session-persistence.test.ts` belong to the user's prior work and must be preserved.)*

---

## 2. Data Model Extensions (`src/lib/types.ts`)

### `Challenge` (Prop & Personal Account Fields)
Beyond EdgeBook's legacy challenge properties, `Challenge` now tracks:
- **Identity & Preset Metadata:** `accountKind`, `accountStatus`, `accountNumber`, `firmId`, `firmName`, `planName`, `presetId`, `presetVerifiedAt`
- **Session & Equity:** `sessionClock` (`"calendar" | "futures" | "cfd"`), `priorPnl`
- **Drawdown & Payout Mechanics:** `initialFloor`, `lockLevelDelta` (upper cap threshold—kept cleanly separate from legacy `drawdownFloor` hard lower-bound minimum), `drawdownFloor`, `payoutLocksFloor`, `payoutsLowerDrawdownBalance`
- **Daily Loss Guardrails:** `dailyLossMode`, `dailyLossOptional`, `dailyLossPctOfDayStart`, `dailyLossSteps`
- **Consistency & Trading Days:** `consistencyLimitPct`, `consistencyScope`, `consistencyBasis`, `consistencyExactIsOver`, `consistencyWarningOnly`, `minTradingDays`, `minDayProfit`
- **Billing & Payout Split:** `billingDayOfMonth`, `billingAmount`, `renewalDisabled`, `profitSplitPct`

### `FeeLedgerEntry` & `JournalSettings`
- `JournalSettings` now persists `feeLedger` (`FeeLedgerEntry[]`) and `dismissedRenewals` alongside existing fields (`dayLimits`, `aiBrain`, `practiceProgress`, `matrixProgress`, etc.).
- Supported ledger kinds: `"eval_fee"`, `"reset"`, `"activation"`, `"subscription"`, `"payout"`, `"other_refund"`.

---

## 3. State Management & Cloud/Local Sync

### Store Actions (`src/lib/store.ts`)
- `saveChallenge`, `deleteChallenge` (cascade-deletes linked trades, plans, traces, and `feeLedger` entries tied to that account), `setPrimaryChallenge` (controls global active account or `null` for `All Accounts`).
- `saveFeeEntry`, `deleteFeeEntry`, `dismissRenewal`, `confirmRenewal` (supports 1-tap renewal confirmation / dismissal directly from `FeeTrackerView`).

### Sync Merge (`src/lib/services/storage.ts`)
- `mergeJournalPayloads` cleanly merges:
  - `challenges` keyed by ID using latest `updatedAt ?? createdAt`
  - `feeLedger` and `dismissedRenewals` arrays
- Works alongside existing `persistNow`, tombstones, and retry queue for Google Drive + local mirror durability.

---

## 4. Core Calculation Engines

### Verified Preset Catalog (`src/lib/prop-presets.ts`)
- Contains **22 firms** (`PROP_FIRMS.length === 22`) and **825 verified presets** (`PROP_PRESETS.length === 825`), tagged `verifiedAt: "2026-11-02"` (sourced from Inklyn's preset tables; Inklyn notes indicate Apex checked Oct 7, funded payout rules Oct 24, other firms Oct 23).
- `challengePatchFromPreset(presetId)` populates accurate defaults on account creation/template selection without preventing manual overrides.

### Drawdown & Payout Chronology (`src/lib/drawdown.ts`)
- `computeDrawdown` combines trade history (`priorPnl` + scoped trades) and chronological payouts (`payoutsForChallenge`).
- **Dual Floor Guard:** Distinguishes `drawdownFloor` (legacy hard lower-bound minimum floor) from `lockLevelDelta` (trailing upper cap / lock trigger).
- **Plan-Specific Payout Balance Rule:** Most firms reduce trailing/drawdown balance when payouts occur (`payoutsLowerDrawdownBalance = true`). Gross-profit funded plans such as **TradeDay Quick Pay Funded** keep `payoutsLowerDrawdownBalance = false`, allowing users to override manually in the challenge form if needed.
- Payouts apply chronologically starting on the payout date so prior day telemetry stays historically exact.

### Prop Rules & Triage (`src/lib/prop-rules.ts`)
- `groupTradesBySession` aggregates trades strictly by the account's `sessionClock` (`futures` 18:00 NY rollover, `cfd` rollover, or `calendar` midnight NY).
- `computeDailyLossStatus` supports fixed dollar limits, `%` of day-start balance (`dailyLossPctOfDayStart`), optional DLLs (`dailyLossOptional`), and stepped dynamic tiers (`dailyLossSteps`, e.g., Tradeify dynamic DLL step transitions & payout resets).
- `computeConsistency` calculates consistency ratio (`biggest day / total profit`) honoring `consistencyScope`, `consistencyBasis`, exact-threshold flags (`consistencyExactIsOver`), and `consistencyWarningOnly`.
- `computeSessionDaysProgress` tracks qualifying days meeting `minDayProfit` toward `minTradingDays`.
- `buildAccountEvaluation` & `sortAccountsByProximity` power both `AccountSwitcher` and `AccountsView`, sorting accounts nearest breach first and flagging `>= 80%` drawdown consumption.

### Fee Ledger & Renewals (`src/lib/fee-ledger.ts`)
- `computeFeeLedgerSummary`: Totals outlays, payouts, refunds, overall Prop Net, and constructs chronological cumulative cost vs. payout step data identifying exact `breakEvenDate`.
- `computeUpcomingRenewals`: Derives monthly subscription renewal alerts from `billingDayOfMonth`, `billingAmount`, and `renewalDisabled` / `dismissedRenewals`.
- `exportFeeLedgerCsv`: Exports clean CSV records for external accounting.

---

## 5. Trading Lab & Account Switcher UI

- **Global Account Switcher (`src/components/shell/account-switcher.tsx`):**
  - 4 responsive variants (`sidebar`, `rail`, `mobile-pill`, `menu`).
  - Pressing `/` opens the popover cleanly—deferring via `queueMicrotask` so inputs or page-level shortcuts calling `e.preventDefault()` take precedence.
- **Trading Lab (`src/app/(workspace)/lab/page.tsx`):**
  - `LabTab`: `"overview" | "accounts" | "fees" | "setups"`.
  - Supported hash routes: `#accounts`, `#accounts-new`, `#challenges`, `#fee-tracker`, `#fees`, `#setups`, `#playbook`. Legacy `#backtesting` / `#backtests` hashes redirect via `router.replace("/backtesting")`.
  - **Command Centre Scroll Physics (`src/components/lab/overview.tsx`):** Full-viewport hero uses Motion `useScroll` + `useTransform` interpolating opacity (`1 -> 0.14`), scale (`1 -> 0.975`), and blur (`0px -> 9px`) into Spatial Hub cards.
  - Sub-views (`accounts`, `fees`, `setups`) show a floating glass capsule (`lab-glass-capsule` in `src/components/lab/lab.css`).

---

## 6. Global Scoping & Timezone Architecture

- **Global Scoping:** `scopeToPrimary` strictly shows untagged entries (no `challengeId`) ONLY when `primaryChallengeId === null` (`All Accounts`). Scoped views display only matching entries; Home `Performance` labels `Settings -> Starting Equity` baseline for aggregate view and keeps per-account health separate.
- **New York Timezone Plumbing (`src/lib/tz.ts`):**
  - Step 1 updated shared calendar/rollover/display helpers (`todayKey()` -> `nyDateKey`, UTC calendar arithmetic, `sessionDateOf`, `nyHour`, `nyMonthYear`) and connected UI components (`calendar-view.tsx`, `minato.tsx`, `game-modes.tsx`, `weekend-boss.tsx`, `lessons/format.ts`, `lessons/writer.tsx`, `weekly.ts`, `review/period.ts`).
  - CSV import helper `normalizeImportedTimestamp` handles `IMPORT_SOURCE_TZ = "Asia/Kolkata"` -> UTC instant -> `America/New_York`.
  - **Pending Audit (Before Step 2):** Manual trade/plan timestamp creation inputs (`entry-form-modal.tsx`, `plan-trade-flow.tsx`, and any direct date/time inputs) must be audited to verify that non-NY users typing wall-clock times (e.g., `7:30 PM IST`) are interpreted in their source timezone -> stored as canonical UTC instant -> rendered in `America/New_York` without double-conversion or label-swapping.
