# Inklym → Edgebook Controlled Implementation Handoff Log

## Micro-Subtask 1B: Header, Progress Stepper & Step 1 (`Firm`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/lab/challenge-form.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/lab/challenge-form.tsx)
- **Changes**:
  - Updated the 4-step progress bar to show `100%` fill on completed steps, `32%` partial fill on the active step, and `0%` on pending steps.
  - Preserved the top-right `X` close button (and `Save` when editing) in the top utility row, and aligned the Step 2–4 `← {backLabel}` pill opposite the main `New account` / `H1` header on the right.
  - Replaced the Step 1 market dropdown (`marketMenuOpen` / `marketMenuRef`) with an inline segmented pill (`Futures`, `Forex`, `Perps` when count > 0, `All`) using `motion/react` `layoutId="ch-market-pill"` spring transitions and `useReducedMotion()`, with counts derived from `PROP_FIRMS`.
  - Added the `/` keyboard hint (`.sf-kbd`) inside the full-width `.sf` search field when empty, and moved `$ Personal account`, `+ My firm isn't listed`, and `Skip, add later` (wired to `onClose`) onto a secondary action row below search.
- **Next**: Awaiting explicit approval for **Micro-Subtask 1C** (Step 2: `Plan & size`).

## Micro-Subtask 1C: Step 2 (`Plan & size`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/lab/challenge-form.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/lab/challenge-form.tsx)
- **Changes**:
  - Added the `Optional daily loss` pill on the right side of the Step 2 firm banner when `visiblePresets.some((p) => p.dailyLossOptional)` is true.
  - Updated `TrajectoryMiniChart` so `Fail $XX,XXX` sits inside the chart footer directly above the bottom dashed fail rule, and `Target $XX,XXX` aligns above the top target line.
  - Updated Step 2 size-card CTA labels to `Log as evaluation`, `Log as funded`, and `Log as instant`.
  - Preserved `planFamilies` + `subVariants` grouping, `Consistency add-on` toggle, and all size/rule calculations.
- **Next**: Awaiting explicit approval for **Micro-Subtask 1D** (Step 3: `Rules`).

## Micro-Subtask 1D: Step 3 (`Rules`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/lab/challenge-form.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/lab/challenge-form.tsx)
- **Changes**:
  - Added `rulesAccepted` UI/workflow state, automatically reset via `ruleSignature` effect whenever any rule value, mode, or preset changes.
  - Updated `RuleBadge` and all 6 rule cards (`Profit target`/`Profit split`, `Max loss`, `Daily loss`, `Max size`, `Consistency`, `Min days`) to display circular `✓` badges when accepted.
  - Removed the inner `bg-ink/[0.03]` wrapper around Profit target / Max loss meters, removed the `Session` row, removed the primary CTA from the right summary card, and switched the summary pill to `✓ Rules set` on acceptance.
  - Added the Step 3 bottom action bar (`← Plan & size` / `← {backLabel}` on left; `Accept [Firm]'s rules` → `[Firm]'s rules, accepted` + `Continue →` on right) and updated the source footer text on acceptance.
- **Next**: Awaiting explicit approval for **Micro-Subtask 1E** (Step 4: `Details`).

## Micro-Subtask 1E: Step 4 (`Details`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/lab/challenge-form.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/lab/challenge-form.tsx)
- **Changes**:
  - Added circular `✓` completion badges beside the `Name` and `Balance` row labels when valid (`name.trim().length > 0`; `startNum > 0` for new accounts or valid positive `currentBalanceInput` when `alreadyTrading` is active).
  - Refined the `To target` meter in the right preview card with a circular knob indicator and accurate progress/remaining calculation when `alreadyTrading` has prior P&L.
  - Preserved `More options` accordion (`Billing day`, `Monthly fee`, `Start date`, `End date`, `Instruments`, `Notes`), `tradeSource` defaulting to `"manual"`, and all existing account creation/save logic.
- **Next**: `challenge-form.tsx` Steps 1–4 complete. Awaiting explicit approval before starting **TASK-13** in `/progress`.

## Micro-Subtask 13A: Pure Data Helpers (`TASK-13`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/lib/stats-deep.ts`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/lib/stats-deep.ts)
- **Changes**:
  - Extended `HeatmapDayCell` and `FourWeekHeatmap` with `totalR: number`, aggregating valid finite `entry.rr` values per day and across the 4-week window while preserving all existing currency `pnl`, `totalPnl`, `trades`, and `activeDays` outputs.
  - Added `HoldScatterPoint`, `HoldScatterThreshold`, `HoldScatterStats`, and `computeHoldScatterStats(entries)` reusing `parseHoldMinutes` and `median`. Filters out missing/negative/non-finite hold durations, preserves zero-P&L breakeven trades (`isWin: null`), keeps `rr: number | null` so R-mode can exclude missing-RR entries, and computes `medianHoldMin` plus `split20m` (`thresholdMin: 20`, `total`, `won`, `lost`, `breakeven`).
- **Next**: Awaiting explicit approval for **Micro-Subtask 13B** (`Hold time × result` & `P&L by half hour · NY time`).

## Micro-Subtask 13B: Overview Charts (`TASK-13`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified / Created Files**:
  - [`src/components/progress/overview-extras.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/overview-extras.tsx) (new)
  - [`src/app/(workspace)/progress/page.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/progress/page.tsx)
- **Changes**:
  - Created `OverviewChartsRow` (`lg:grid-cols-12`, 6/6 split) with:
    - `HoldTimeScatterCard`: consumes `computeHoldScatterStats(entries)` from `src/lib/stats-deep.ts`; renders responsive SVG scatter plot with `0` baseline, vertical `20m` threshold, `var(--profit)` / `var(--loss)` / `var(--muted)` points, `20m+ · won X, lost Y` header summary, and `$ | R` switching (excluding `rr === null` in R mode).
    - `HalfHourPnlCard`: consumes `computeHalfHourStats(entries)` using `America/New_York` `"HH:MM"` slots without browser-local timezone conversion; highlights the best 30m window (`Best HH:MM · ...`) and supports `$ | R` switching.
  - Placed `OverviewChartsRow` above `SliceBreakdown` and `DailyBars` in `/progress` Overview.
- **Known Unrelated Test Note**: Previously observed `npm test` failure in `tests/backtesting/drawings.test.ts:77:8` (`3 !== 4`, `"temp measure drawings do not pollute undo history"`) remains unrelated and untouched.
- **Next**: Awaiting explicit approval for **Micro-Subtask 13C** (`Worth knowing` & `The last 4 weeks`).

## Micro-Subtask 13C: `Worth knowing` & `The last 4 weeks` (`TASK-13`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified Files**:
  - [`src/components/progress/overview-extras.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/overview-extras.tsx)
  - [`src/app/(workspace)/progress/page.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/progress/page.tsx)
- **Changes**:
  - Added `WorthKnowingRow` (3-column `.panel` grid):
    - **Pass odds**: Runs `runMonteCarlo` using the active evaluation `challenge` rules and user's derived win rate / avg win R / avg loss USD / trades per day; displays `No active eval` with a link to `/lab` when no active evaluation challenge exists, or `Need 5+ trades` when `< 5` decided trades or missing wins/losses.
    - **Best window**: Uses `computeSlices(entries, "day")` respecting `currency | r` unit, with `Trades ›` link to `/journal`.
    - **Rules kept**: Uses `computeDisciplineStats(entries)` and `dayLogs` count, displaying `keptDays of totalCheckedDays days` (or clean empty state when no rule checks are logged), with `Trades ›` link to `/journal`.
  - Added `FourWeekHeatmapCard` (`The last 4 weeks`):
    - Uses `computeFourWeekHeatmap(entries)` (4×5 Mon–Fri grid + `Week` totals column + overall total badge + active days count).
    - Supports both `currency` (`pnl`) and `r` (`totalR`) modes, visually distinguishes no-trade days (`trades === 0`, `—`) from zero-P&L trading days (`trades > 0 && val === 0`, `$0` / `0.00R`), and links each day cell to `/journal?date=YYYY-MM-DD`.
- **Known Unrelated Test Note**: Previously reported `npm test` failure in `tests/backtesting/drawings.test.ts:77:8` (`3 !== 4`, `"temp measure drawings do not pollute undo history"`) remains unrelated and untouched.
- **Next**: `TASK-13` is complete. Awaiting explicit approval before starting **TASK-14**.

## Micro-Subtask 14A: `computeDayAfterTradeStats` (`TASK-14`)
- **Status**: Complete (`npm run typecheck` and `tests/journal/stats-deep.test.ts` passed)
- **Modified Files**:
  - [`src/lib/stats-deep.ts`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/lib/stats-deep.ts)
  - [`tests/journal/stats-deep.test.ts`](file:///Users/nandigamkanakeswararao/pictures/ox-test/tests/journal/stats-deep.test.ts)
- **Changes**:
  - Implemented `computeDayAfterTradeStats(entries: JournalEntry[], ordinal: 1 | 2 | 3 | 4): DayAfterTradeStats` returning `{ ordinal, wonIt, lostIt }` with `days`, `restTrades`, `restNetPnl`, `restTotalR` (`null` if any rest-of-day trade lacks valid `rr`), `greenDays`, `redDays`, `breakevenDays`, and `dayOutcomes`.
  - Excludes days with `< ordinal + 1` trades, ignores invalid dates/non-finite P&L, sorts chronologically via `sortEntriesChronologically`, and skips breakeven target trades (`target.pnl === 0`) from `wonIt`/`lostIt`.
  - Added unit tests in `tests/journal/stats-deep.test.ts` covering ordinals 1–4, `< n + 1` exclusion, chronological ordering, duplicate timestamps, green/red/breakeven rest-of-day, missing RR (`null`), invalid dates/times, empty input, and frozen input immutability.
- **Next**: Awaiting explicit approval for **Micro-Subtask 14B** (`Drawdown from high`, `Your drawdowns, one by one` & `How did the day end after trade #`).

## Micro-Subtask 14B: `Day after trade #`, `Drawdown from high` & `Your drawdowns, one by one` (`TASK-14`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/progress/behaviour-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/behaviour-view.tsx)
- **Changes**:
  - Preserved existing `After a loss`, `Trade of the day`, and `Hold duration` cards at the top of `BehaviourView`.
  - Added **Day after trade #** (`computeDayAfterTradeStats`) with interactive `1st | 2nd | 3rd | 4th` `layoutId` spring pill selector, `Won it` / `Lost it` rows, day counts (`G / R / BE`), square-per-day strip, `restNetPnl` in currency mode, and `restTotalR` (showing `—` / `R unavailable` when `null`) in R mode.
  - Added **Drawdown from high** (`computeDrawdownEpisodes`) responsive underwater SVG curve with `0` baseline, `--loss` area/stroke, date axis, and unclipped hover pill (currency-only in both unit modes).
  - Added **Your drawdowns, one by one** episode list showing depth (`$`), `daysDown`, and `daysToRecover` (`Unrecovered` / `Open` for open episodes).
- **Next**: Awaiting explicit approval for **Micro-Subtask 14C** (`After a win or a loss`, `Streaks, timing and R` & `Size`).

## Micro-Subtask 14C: `After a win or a loss`, `Streaks, timing and R` & `Size` (`TASK-14`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/progress/behaviour-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/behaviour-view.tsx)
- **Changes**:
  - Added **After a win or a loss** (`computeAfterStreakStats`) rendering all four categories (`After 2 wins`, `After 1 win`, `After 1 loss`, `After 2 losses`) with trade count, win rate, `avgPnl` in currency mode, and `avgR` (`—` / `R unavailable` when `null`) in R mode.
  - Added **Streaks, timing and R** (`computeStreakAndHoldStats`) rendering the 6-bucket R-multiple histogram (`≤−2R` to `+3R+`), longest win/loss trade streaks, longest green/red day streaks, avg green/red day (`$`), and winners vs. losers median hold time (`—` when `null`).
  - Added **Size** scaling impact (`computeSlices(entries, "size")`) showing trade counts, win rate, avg and net in currency or R mode.
- **Next**: `TASK-14` is complete. Awaiting explicit approval before starting **TASK-15**.

## Micro-Subtask 15A: 5×5 Stop-Loss × Profit-Target Matrix (`TASK-15`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/progress/what-if-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/what-if-view.tsx)
- **Changes**:
  - Added the 5×5 Stop-Loss × Profit-Target Matrix (`When should you stop for the day?`) below the dual-curve + rules row using `computeStopTargetMatrix(entries)` memoized on `[entries]`.
  - Clicking any cell updates `maxDailyLossOn` / `maxDailyLoss` and `dailyProfitCapOn` / `dailyProfitCap` to match that cell's `stopUsd` and `targetUsd` (`null` = `Never`).
  - Distinct visual states for `isSelected` (`Active` / `border-ink`) vs `cell.isBest` (`Best` / `border-gold/55`) vs both (`Best · Active`).
  - Always renders currency (`$`) in both `$` and `R` modes, with a clean empty state when `entries.length === 0`.
- **Next**: Awaiting explicit approval for **Micro-Subtask 15B** (`Pass odds by risk size` ladder).

## Micro-Subtask 15B: Pass Odds by Risk Size (`TASK-15`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified Files**:
  - [`src/app/(workspace)/progress/page.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/progress/page.tsx)
  - [`src/components/progress/what-if-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/what-if-view.tsx)
- **Changes**:
  - Passed `challenge={challenge}` from `progress/page.tsx` into `WhatIfView`.
  - Added `Pass odds by risk size` (`RISK_LADDER = [150, 200, 250, 350, 500]`) wired to `runMonteCarlo` using the active evaluation challenge rules (`targetUsd`, `maxDrawdownUsd`, `drawdownMode`, `lockProfitUsd`, `dailyLossLimitUsd`) and derived trader stats (`winRate`, `avgWinR`, `tradesPerDay`), memoized on `[challenge, entries]`.
  - Renders `No active eval` with a `/lab` link when `challenge` is null or not an evaluation, and `Need 5+ trades` when `< 5` decided trades or missing wins/losses exist.
- **Next**: `TASK-15` is complete. Awaiting explicit approval before starting **TASK-16**.

## Micro-Subtask 16A: `Tags` Search, Category Counts & Column Sorting (`TASK-16`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified File**: [`src/components/progress/tags-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/tags-view.tsx)
- **Changes**:
  - Added `.sf` search input (`query` state + clear button) filtering tags by `row.label` case-insensitively in combination with category filter.
  - Added `categoryCounts` (`all`, `setup`, `feeling`, `mistake`) displayed on the category filter pills.
  - Added deterministic ascending/descending column sorting (`Name`, `Trades`, `Win %`, `R/trade`, `Net`) on a copied array without mutating `allRows`; missing `avgR === null` values sort to the bottom without coercing to `0`.
  - Preserved existing tag extraction, `Sparkline` curves, currency/R formatting, and empty states.
- **Next**: Awaiting explicit approval for **Micro-Subtask 16B** (`DisciplineView`).

## Micro-Subtask 16B: `DisciplineView` (`TASK-16`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified / Created Files**:
  - [`src/components/progress/discipline-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/discipline-view.tsx) (new)
  - [`src/app/(workspace)/progress/page.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/progress/page.tsx)
- **Changes**:
  - Implemented `DisciplineView` consuming `computeDisciplineStats(entries)` and `EquityCurve`:
    - **Kept days vs broken days**: dual `EquityCurve` (`points` = kept days, `comparisonPoints` = broken days) supporting both `currency` and `r` modes (excluding days without valid RR in R mode).
    - **Day averages & Logging completeness**: kept/broken day averages (`keptAvgPnl`/`brokenAvgPnl` or `keptAvgR`/`brokenAvgR`, showing `—` when `0` days or missing R) and `R-multiples`, `Notes`, and `Checklist` completion bars.
    - **Checklist: followed vs skipped**: `checklistImpact` rows with `followedCount/totalCount`, win-rate comparison, and `diffPct` badge.
    - **Feelings & mistakes**: aggregates recorded `review.psychology`, `review.execution`, `review.postLossGate`, and `review.followUp` fields with trade count, win rate, and net (`netPnl` or `totalR`, `—` when R unavailable).
  - Wired `DisciplineView` into `/progress?tab=discipline`.
- **Next**: Awaiting explicit approval for **Micro-Subtask 16C** (`StrategiesView`).

## Micro-Subtask 16C: `StrategiesView` (`TASK-16`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified / Created Files**:
  - [`src/components/progress/strategies-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/strategies-view.tsx) (new)
  - [`src/app/(workspace)/progress/page.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/progress/page.tsx)
- **Changes**:
  - Created `StrategiesView` using `computeStrategySummaries`, `computeSlices`, `computeDisciplineStats`, `sortEntriesChronologically`, `EquityCurve`, and `Sparkline`:
    - Clickable strategy list with R sparklines, trades, win %, `R/trade` (`—` when `null`), and net (`$` or `R`).
    - Selected strategy summary card (`Profit factor`, `Win rate`, `Avg hold`, `Trades`) + `Every trade, in R` cumulative `EquityCurve` (excluding trades missing finite `rr`).
    - `Where it works` 6-dimension `layoutId` pill selector (`Day`, `Time`, `Session`, `Hold`, `Side`, `Instrument`) computed strictly on `strategyEntries`.
    - `Checklist` impact + `Recent trades` (latest 6 chronologically, linked to `/journal?date=YYYY-MM-DD`, showing `—` in R mode when `rr` is missing).
  - Wired `StrategiesView` into `/progress?tab=strategies`.
- **Next**: Awaiting explicit approval for **Micro-Subtask 16D** (`PropStatsView` + `Prop` tab).

## Micro-Subtask 16D: `PropStatsView` & `Prop` Tab (`TASK-16`)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified / Created Files**:
  - [`src/components/progress/insight-banner.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/insight-banner.tsx)
  - [`src/components/progress/prop-stats-view.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/progress/prop-stats-view.tsx) (new)
  - [`src/app/(workspace)/progress/page.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/progress/page.tsx)
- **Changes**:
  - Added `"prop"` to `ProgressTabId` and inserted `{ id: "prop", label: "Prop" }` between `Discipline` and `Strategies` in `TABS`.
  - Created `PropStatsView` using real `challenges`, `entries`, and `feeLedger` (even when `Sample preview` is active or `< 10` trades exist):
    - **Career summary**: `Net from props`, `Evals finished`, `Pass rate`, `Paid to firms`, `Payouts` (all monetary values explicitly kept in `$`).
    - **Active challenge**: `Room to floor`, `Balance`, and `Tightest days` (linked to `/journal?date=YYYY-MM-DD`).
    - **What ends your accounts**: counts failed/breached accounts by `Trailing / max drawdown`, `Daily loss limit`, or `Manual / other` (or clean empty state when 0 failures).
    - **By firm and plan**: grouped rollup of accounts, pass/fail counts, paid, and net.
  - Shows a clean empty state (`No prop accounts yet`) with a link to `/lab` when no prop accounts exist.
- **Complete**: All planned implementation subtasks (`challenge-form.tsx` Steps 1–4, `TASK-13`, `TASK-14`, `TASK-15`, `TASK-16`) are complete.

## Workspace Shell: Restored `Sidebar` & `TabletRail` (Removed Top Rail)
- **Status**: Complete (`npm run typecheck` passed)
- **Modified Files**:
  - [`src/components/shell/nav.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/components/shell/nav.tsx)
  - [`src/app/(workspace)/layout.tsx`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/(workspace)/layout.tsx)
  - [`src/app/globals.css`](file:///Users/nandigamkanakeswararao/pictures/ox-test/src/app/globals.css)
- **Changes**:
  - Removed `FloatingDock` (top rail) and restored Edgebook's frosted `Sidebar` (`>= 1280px`) and `TabletRail` (`768px–1279px`), keeping `MobileTopBar` and `BottomTabs` intact for `< 768px`.
  - Included `/progress` (`Analytics`) in `NAV_ITEMS` alongside `Home`, `Feed`, `Lessons`, `Journal`, `Practise`, `Trading Lab`, `Backtesting`, and `Friends`.
  - Applied Apple-style `motion/react` spring active indicators (`layoutId="nav-active"` / `layoutId="rail-active"`), `--ease-ios` (`cubic-bezier(0.32, 0.72, 0, 1)`) collapse/expand transitions, `whileTap` micro-interactions, and `useReducedMotion()` support, while preserving `AccountSwitcher`, `BalancePrivacyToggle`, `ThemeToggle`, and `SettingsGear`.
  - Restored `--sidebar-w`, `--rail-w`, `--content-max`, `[data-wide="true"]`, and `.app-main` left/top padding in `globals.css` and `layout.tsx`.
