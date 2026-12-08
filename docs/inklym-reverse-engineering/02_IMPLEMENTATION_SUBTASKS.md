# 02 — Implementation Subtasks (Dependency-Ordered)

> **Design Preservation**: All subtasks MUST preserve `edgebook`'s light/dark theme tokens (`src/app/globals.css`), `Inter`/`JetBrains Mono`/`Instrument Serif` fonts, `.panel` (`1px solid var(--line)`, `14px` radius) and `.lb-card` (`20px` radius) conventions, and Zustand + IndexedDB + Google Drive sync architecture.

---

### TASK-01: Pure Analytics & Behavioural Computation Helpers
- **Objective**: Add pure TypeScript computation functions in `src/lib/stats.ts` (or a sibling helper `src/lib/stats-behaviour.ts` re-exported from `src/lib/stats.ts`) for `What Ink noticed` insights, `$` vs `R` normalization, post-loss wait-time buckets, trade-of-day ordinal expectancy, hold-time expectancy, and slice breakdowns (`Day`, `Session`, `Time`, `Symbol`, `Frequency`, `Hold time`, `Size`, `Month`, `Week of month`, `Side`).
- **Exact File Paths**: `src/lib/stats.ts`, `src/lib/types.ts` (read-only reference), `tests/journal/stats-behaviour.test.ts` (new unit test).
- **Components Involved**: None (pure domain logic).
- **Technical Requirements**:
  - Operate on `JournalEntry[]` from `src/lib/types.ts`.
  - Support both currency (`$`) and R-multiple (`R`) modes cleanly; handle entries missing `risk` or `exitTime` gracefully (exclude from R/hold-time buckets without throwing).
  - Return deterministic insight objects (`{ id, headline, deltaLabel, href }`) when sample thresholds are met.
- **Visual Specifications**: N/A (data layer).
- **Expected Behaviour**: Given a list of trades, returns structured slices, behavioural buckets, and up to 4 ranked insights.
- **Dependencies**: None.
- **Acceptance Criteria**: All pure functions handle empty arrays, 1 trade, and missing optional fields; unit tests pass.
- **Testing Instructions**: Register `tests/journal/stats-behaviour.test.ts` in `tests/run-all.ts` and run `npm test` and `npm run typecheck`.
- **Potential Risks**: `JournalEntry` timestamps or R-multiples may be optional on legacy entries — guard every division and timestamp diff.

---

### TASK-02: Counterfactual "What-If" Rule Replay Engine
- **Objective**: Implement a pure rule-replay simulator that replays historical `JournalEntry[]` under toggleable daily discipline rules (e.g., max daily loss, max trades per day, stop after N consecutive losses, stop at daily profit target) and outputs both baseline and counterfactual `CurvePoint[]` series plus net dollar/R delta.
- **Exact File Paths**: `src/lib/review/what-if.ts` (new), `src/lib/stats.ts`, `tests/journal/what-if.test.ts` (new).
- **Components Involved**: None (pure engine).
- **Technical Requirements**:
  - Group trades by trading day (`src/lib/tz.ts` helpers), sort chronologically, and simulate skipping subsequent trades once a toggled rule triggers.
  - Output `{ baseline: CurvePoint[], replayed: CurvePoint[], deltaUsd: number, deltaR: number, skippedTradeIds: string[] }`.
- **Visual Specifications**: N/A (data layer).
- **Expected Behaviour**: Toggling any rule produces deterministic filtered equity curves and exact trade-skip counts.
- **Dependencies**: `TASK-01`.
- **Acceptance Criteria**: Unit tests verify each rule type individually and in combination; `npm test` passes.
- **Testing Instructions**: Run `npm test` and `npm run typecheck`.
- **Potential Risks**: Multi-account filtering must be respected so rules don't mix separate prop accounts unless "All accounts" is explicitly selected.

---

### TASK-03: Prop-Firm Monte Carlo Pass-Odds Simulator
- **Objective**: Build a deterministic/seeded 1,000-run Monte Carlo evaluation simulator using `edgebook`'s existing prop-firm presets (`src/lib/prop-presets.ts` and `src/lib/prop-rules.ts`), plus sensitivity deltas ("Win +4%", "Lower risk", "Higher avg win").
- **Exact File Paths**: `src/lib/lab/monte-carlo.ts` (new), `src/lib/prop-presets.ts` (read/reuse), `src/lib/prop-rules.ts` (read/reuse), `tests/journal/monte-carlo.test.ts` (new).
- **Components Involved**: None (pure engine).
- **Technical Requirements**:
  - Inputs: `{ targetUsd, maxDrawdownUsd, trailingMode: "eod" | "intraday" | "static", lockBalanceUsd?, dailyLossUsd?, winRate, avgWinR, riskPerTradeUsd, tradesPerDay, runs?: 1000 }`.
  - Outputs: `{ passRatePct, failRatePct, medianDaysToPass, samplePaths: number[][], sensitivities: SensitivityDelta[] }`.
- **Visual Specifications**: N/A (data layer).
- **Expected Behaviour**: Simulates EOD vs intraday trailing drawdown accurately and returns 28–60 representative paths for SVG rendering.
- **Dependencies**: None (can run in parallel with `TASK-01`).
- **Acceptance Criteria**: Unit tests verify 100% win rate passes, 0% win rate fails, and trailing floor locks as configured.
- **Testing Instructions**: Run `npm test` and `npm run typecheck`.
- **Potential Risks**: Running 1,000 × 40-day loops on every slider tick could jank UI — debounce slider inputs or cap path retention to 60 sample trajectories.

---

### TASK-04: Reusable Sparkline & Dual-Curve Extensions for `edgebook` Charts
- **Objective**: Extend `src/components/charts/equity-curve.tsx` to support an optional secondary comparison curve (for What-If replay) and `$` \| `R` formatting, and add a lightweight `<Sparkline />` SVG component for strategy/tag tables.
- **Exact File Paths**: `src/components/charts/equity-curve.tsx`, `src/components/charts/sparkline.tsx` (new).
- **Components Involved**: `EquityCurve`, `Sparkline`.
- **Technical Requirements**:
  - Keep existing `EquityCurve` props backward-compatible so `src/components/dashboard/performance.tsx` works unchanged.
  - Add optional `comparisonPoints?: CurvePoint[]` (rendered as dashed/muted stroke) and `unit?: "currency" | "r"`.
  - `<Sparkline />` renders a crisp SVG (`viewBox="0 0 120 48"`) using `var(--profit)`, `var(--loss)`, or `var(--muted)`.
- **Visual Specifications**:
  - Preserve `edgebook` `--profit`, `--loss`, `--line`, `--font-mono` tokens and `motion/react` `pathLength` animation.
  - Respect `prefers-reduced-motion`.
- **Expected Behaviour**: Existing dashboard chart behaves identically; new props enable dual-curve comparison and compact table sparklines.
- **Dependencies**: None.
- **Acceptance Criteria**: `npm run typecheck` and `npm run lint` pass; existing `/dashboard` `EquityCurve` renders with zero regressions.
- **Testing Instructions**: Run `npm run typecheck` and `npm run lint`; visually verify `/dashboard` in `npm run dev`.
- **Potential Risks**: Y-axis domain must encompass both `points` and `comparisonPoints` min/max when `comparisonPoints` is provided.

---

### TASK-05: `/progress` Multi-Tab Analytics Shell & Insight Banner
- **Objective**: Upgrade `src/app/(workspace)/progress/page.tsx` with an Ink-inspired multi-tab analytics sub-navigation (`Overview`, `Behaviour`, `What if`, `Discipline`, `Strategies`, `Tags`), `$` \| `R` unit toggle, and a top `What edgebook noticed` insight banner in `.panel` styling.
- **Exact File Paths**: `src/app/(workspace)/progress/page.tsx`, `src/components/progress/insight-banner.tsx` (new), `src/components/progress/slice-breakdown.tsx` (new).
- **Components Involved**: `Segmented` (from `src/components/lab/lab-ui.tsx` or `motion/react` `layoutId` tabs), `EquityCurve`, `DailyBars`.
- **Technical Requirements**:
  - Preserve `edgebook`'s `Sidebar`/`TabletRail`/`BottomTabs` shell — place the 6-tab bar inside `/progress` content header.
  - When user has `< N` trades (configurable threshold, e.g. 10), show a clean empty/progress state (or optional sample preview if approved in `Q-03`).
- **Visual Specifications**:
  - Use `.panel` (`1px solid var(--line)`, `14px` radius, `var(--surface)` bg) and `--ease-ios` transitions; avoid `#050505` or `Geist` overrides.
- **Expected Behaviour**: Switching tabs updates URL query (`?tab=behaviour`) smoothly with `motion/react` transitions and `$` / `R` unit toggle updates all KPIs and charts.
- **Dependencies**: `TASK-01`, `TASK-04`.
- **Acceptance Criteria**: All tabs render without runtime errors; unit toggle updates KPIs and `EquityCurve`.
- **Testing Instructions**: Run `npm run typecheck`, `npm run lint`, and inspect `/progress` across desktop and mobile viewports.
- **Potential Risks**: Overcrowding mobile header — make the tab strip horizontally scrollable (`overflow-x-auto`) on `<768px`.

---

### TASK-06: Behaviour, What-If & Tag-Matrix Sub-Views in `/progress`
- **Objective**: Implement the `Behaviour`, `What if`, and `Tags` panels inside `/progress` using `TASK-01`, `TASK-02`, and `TASK-04` (Recharts `BarChart` / `DailyBars` style for behavioural buckets, dual-curve `EquityCurve` + rule switches for `What if`, and `Sparkline` table for `Tags`).
- **Exact File Paths**: `src/components/progress/behaviour-view.tsx` (new), `src/components/progress/what-if-view.tsx` (new), `src/components/progress/tags-view.tsx` (new), `src/app/(workspace)/progress/page.tsx`.
- **Components Involved**: `DailyBars` pattern (`recharts`), `EquityCurve`, `Sparkline`.
- **Technical Requirements**:
  - Clicking a rule toggle in `What if` immediately recomputes `whatIfReplay()` and animates the comparison curve.
  - `Tags` view filters between All / Setups / Feelings / Mistakes using `edgebook` tag data (`src/lib/tagging/`).
- **Visual Specifications**: `.panel` cards in 12-col responsive grid (`lg:grid-cols-12` with `8/4` and `7/5` proportions inspired by Ink's `/stats` layout, using `edgebook` spacing and `14px` radius).
- **Expected Behaviour**: Smooth interactive rule toggles and tag filters with zero layout shift.
- **Dependencies**: `TASK-02`, `TASK-05`.
- **Acceptance Criteria**: `npm run typecheck` and `npm run lint` pass; toggling rules updates delta KPIs accurately.
- **Testing Instructions**: Verify with seeded/test trades in `/progress?tab=what-if` and `/progress?tab=behaviour`.
- **Potential Risks**: Large trade histories (>2,000 entries) — memoize `useMemo` computations keyed by `entries` and active filters.

---

### TASK-07: Pass-Odds Monte Carlo Widget in `/lab`
- **Objective**: Add a "Pass Odds" Monte Carlo simulator tab/sheet inside Trading Lab (`/lab`), wired to `edgebook`'s existing prop presets (`src/lib/prop-presets.ts`) and active challenge stats.
- **Exact File Paths**: `src/components/lab/pass-odds-view.tsx` (new), `src/components/lab/pass-odds-fan.tsx` (new), `src/app/(workspace)/lab/page.tsx`.
- **Components Involved**: `Lab` shell, `Segmented`, `Button`.
- **Technical Requirements**:
  - Pre-fill firm rules from `src/lib/prop-presets.ts` and optionally pre-fill win rate / avg R from the user's `useApp().entries`.
  - Render `<svg viewBox="0 0 760 320">` fan chart with target line (`var(--profit)`), trailing floor (`var(--loss)`), and 28–60 sample replay paths.
- **Visual Specifications**: Use `.lb-card` (`20px` radius, `1px solid var(--line)`) and `.num` tabular numerals.
- **Expected Behaviour**: Adjusting firm preset, win rate, avg R, risk, or trades/day recalculates pass odds, median days, and sensitivity suggestions.
- **Dependencies**: `TASK-03`.
- **Acceptance Criteria**: `npm run typecheck`, `npm run lint`, and visual check on `/lab`.
- **Testing Instructions**: Test across desktop and mobile sheet breakpoints in `lab.css`.
- **Potential Risks**: Ensure `lab.css` classes don't collide with `globals.css`.

---

### TASK-08: Day-First Plan-to-Review Strip in `/journal`
- **Objective**: Add an Ink `/days`-inspired `Trades | Days` mode toggle and a weekly Mon–Fri Plan → Trade → Review strip with streak counter to `/journal` (`src/app/(workspace)/journal/page.tsx`), reusing `TradePlan` and `NoTradeLog` in `src/lib/store.ts`.
- **Exact File Paths**: `src/app/(workspace)/journal/page.tsx`, `src/components/journal/days-strip.tsx` (new), `src/components/journal/journal-model.ts`.
- **Components Involved**: `Segmented`, `CalendarView` patterns.
- **Technical Requirements**:
  - Show current week Mon–Fri cells with Plan status, trade count/P&L, and Review status (`All / Planned / Reviewed / To review` filter pills).
- **Visual Specifications**: `.panel` cards, `var(--profit)` / `var(--loss)` / `var(--gold)` accents.
- **Expected Behaviour**: Clicking a day cell opens/filters that day's plan, trades, and reflection.
- **Dependencies**: None (independent UI enhancement).
- **Acceptance Criteria**: Existing `/journal` list/filter/move-to-challenge flows continue working; `npm run typecheck` passes.
- **Testing Instructions**: Verify `/journal` in `npm run dev` and run `npm test`.
- **Potential Risks**: Timezone alignment — always use `src/lib/tz.ts` day keys.

---

### TASK-09: Balance-Privacy Toggle in Workspace Shell
- **Objective**: Add a global "Hide balances" privacy toggle (inspired by Ink's top-dock eye toggle) to `src/lib/ui-store.ts` and `src/components/shell/nav.tsx`, masking dollar amounts with `••••` across KPI cards when enabled.
- **Exact File Paths**: `src/lib/ui-store.ts`, `src/components/shell/nav.tsx`, `src/lib/format.ts`, `src/components/dashboard/stat-card.tsx`.
- **Components Involved**: `Sidebar`, `TabletRail`, `MobileTopBar`, `StatCard`.
- **Technical Requirements**: Store `hideBalances: boolean` in `useUi` (persisted in `localStorage` under `edgebook.hideBalances`).
- **Visual Specifications**: Subtle icon button next to `ThemeToggle` in `Sidebar` / `MobileTopBar`.
- **Expected Behaviour**: Toggling hides/reveals all currency figures without altering layout width (use `tabular-nums`).
- **Dependencies**: None.
- **Acceptance Criteria**: `npm run typecheck`, `npm run lint`, and zero layout shift when toggled.
- **Testing Instructions**: Toggle in `Sidebar` and verify `/dashboard`, `/journal`, and `/lab` mask currency values.
- **Potential Risks**: Ensure `formatMoney` callers that export CSV or compute math never use the masked display string.

---

### TASK-10: `inkPad`-Style Trade-Linked Daily Notes in `/lessons`
- **Objective**: Add an auto-populated `"Today's Trades"` and `"Setups / Mistakes"` context drawer/block inside `/lessons` (`src/components/lessons/writer.tsx`) so daily notes automatically reference the day's logged trades and tags.
- **Exact File Paths**: `src/components/lessons/writer.tsx`, `src/app/(workspace)/lessons/page.tsx`, `src/components/lessons/trade-context-strip.tsx` (new).
- **Components Involved**: TipTap `writer.tsx`, `useApp()` (`entries`, `plans`, `dayLogs`).
- **Technical Requirements**:
  - Read today's (or selected date's) `JournalEntry[]` from `useApp()` and render clickable trade pills + one-click `"Insert trade summary"` into the TipTap editor.
  - Add quick-start templates: `Pre-market plan` and `Post-session review`.
- **Visual Specifications**: `.panel` surface, `var(--line)` hairline border, `var(--font-mono)` `.num` P&L badges.
- **Expected Behaviour**: Opening a daily note shows today's trades automatically without manual copy-paste.
- **Dependencies**: None.
- **Acceptance Criteria**: `npm run typecheck`, `npm run lint`, and existing `/lessons` save/load to Google Drive/IndexedDB remain intact.
- **Testing Instructions**: Create a lesson note in `/lessons/new` and verify trade summary insertion.
- **Potential Risks**: Keep TipTap schema backward-compatible with existing saved lesson HTML/JSON.

---

### TASK-11: Macro News Calendar Strip in `/calendar`
- **Objective**: Surface a collapsible `"This Week's High-Impact Releases"` strip inside `/calendar` (`src/app/(workspace)/calendar/page.tsx`) powered by the existing `/api/minato/news` endpoint, with currency/impact filters and news-day P&L summary.
- **Exact File Paths**: `src/app/(workspace)/calendar/page.tsx`, `src/components/calendar/news-strip.tsx` (new), `src/app/api/minato/news/route.ts` (read-only).
- **Components Involved**: `CalendarView`, `NewsStrip`.
- **Technical Requirements**:
  - Fetch `/api/minato/news`, filter by `High` / `Medium` / `Low` impact and currency, and cross-reference dates with `useApp().entries` to show P&L on high-impact news days.
- **Visual Specifications**: `.panel` container matching `CalendarView` spacing and `edgebook` tokens.
- **Expected Behaviour**: Traders see upcoming red-folder releases and their historical performance on news days directly inside `/calendar`.
- **Dependencies**: None.
- **Acceptance Criteria**: `npm run typecheck`, `npm run lint`, and graceful fallback if `/api/minato/news` is offline/empty.
- **Testing Instructions**: Open `/calendar` in `npm run dev` and toggle impact filters.
- **Potential Risks**: Handle timezone conversion cleanly via `src/lib/tz.ts`.

---

### TASK-12: Customizable Time-Window & Multi-Filter Bar for `/progress`
- **Objective**: Add a persistent top filter bar to `/progress` (`Last 7D`, `Last 30D`, `Last 42D`, `90D`, `All`, plus custom Instrument, Side, Session, and Account filters) so every tab (`Overview`, `Behaviour`, `What if`, `Discipline`, `Prop`, `Strategies`, `Tags`) dynamically recomputes on the filtered subset.
- **Exact File Paths**: `src/app/(workspace)/progress/page.tsx`, `src/components/progress/filter-bar.tsx` (new), `src/lib/stats-behaviour.ts`.
- **Technical Requirements**: Filter `activeEntries` via a pure `filterAnalyticsEntries(entries, filter)` helper before passing to all sub-views; persist active filter in URL query params.
- **Visual Specifications**: Compact `.panel` / `.glass` pill bar with `motion/react` `layoutId` active indicator and minimal 1–3 word labels.
- **Dependencies**: `TASK-05`.

---

### TASK-13: In-Depth `Overview` Additions (4-Week Heatmap, Half-Hour Edge & Hold × Result)
- **Objective**: Upgrade `/progress` Overview with Ink's `The last 4 weeks` Mon–Fri P&L grid, `P&L by half hour · NY time` bar chart, `Hold time × result`, and `Worth knowing` 3-card summary (`Pass odds`, `Best window`, `Discipline`), each with `Trades ›` drill-down.
- **Exact File Paths**: `src/lib/stats-behaviour.ts`, `src/components/progress/overview-extras.tsx` (new), `src/app/(workspace)/progress/page.tsx`.
- **Dependencies**: `TASK-12`.

---

### TASK-14: In-Depth `Behaviour` Additions (Drawdown Episodes, Streaks, R-Histogram & Day-After-Trade #)
- **Objective**: Expand `BehaviourView` with Ink's `Drawdown from high` + `Your drawdowns, one by one` (depth, days down, recovery days), `How did the day end after trade #` (`1st`–`4th` selector), `After a win or a loss` (`1W/2W/1L/2L`), `Streaks, timing and R` (R-multiple histogram + winners vs losers median hold time), and `Size` scaling impact.
- **Exact File Paths**: `src/lib/stats-behaviour.ts`, `src/components/progress/behaviour-view.tsx`.
- **Dependencies**: `TASK-12`.

---

### TASK-15: In-Depth `What-If` 5×5 Stop/Target Matrix & Risk-Size Pass-Odds Ladder
- **Objective**: Upgrade `WhatIfView` with Ink's interactive **5×5 Stop-Loss × Profit-Target Matrix** (`When should you stop for the day?` — clickable cells highlighting optimal stop/target combo) and **Pass odds by risk size** (`$150`–`$500` ladder wired to `runMonteCarlo`).
- **Exact File Paths**: `src/lib/review/what-if.ts`, `src/components/progress/what-if-view.tsx`.
- **Dependencies**: `TASK-02`, `TASK-03`, `TASK-12`.

---

### TASK-16: In-Depth `Discipline`, `Prop`, `Strategies` Drill-Down & Searchable `Tags`
- **Objective**: Build out the remaining 4 tabs in `/progress` to match Ink's depth:
  - `Discipline`: `Kept days vs broken days`, rule-break cost & post-break expectancy, logging completeness %, Feelings & Mistakes ROI, and `Checklist: followed vs skipped` win-rate diff.
  - `Prop`: Active challenge room-to-floor, `Tightest days`, `What ends your accounts`, and `By firm and plan` table.
  - `Strategies`: Clickable strategy list updating `Every trade, in R` curve, `Where it works` (`Day/Time/Session/Hold/Side/Instrument`), `Checklist` impact, and `Recent trades`.
  - `Tags`: Search input, `All / Tags / Feelings / Mistakes` counts, and column sorting (`Net`, `R/trade`, `Win %`, `Trades`, `Name`).
- **Exact File Paths**: `src/lib/stats-behaviour.ts`, `src/components/progress/discipline-view.tsx` (new), `src/components/progress/prop-stats-view.tsx` (new), `src/components/progress/strategies-view.tsx` (new), `src/components/progress/tags-view.tsx`, `src/app/(workspace)/progress/page.tsx`.
- **Dependencies**: `TASK-12`.
