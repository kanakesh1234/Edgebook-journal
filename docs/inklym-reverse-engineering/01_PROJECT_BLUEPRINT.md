# 01 — Project Blueprint: Ink (`https://inklyn.app`) → `edgebook`

> **Note on Directory Naming**: Per task specification, documentation is stored under `docs/inklym-reverse-engineering/`, while the live reference website inspected is **`https://inklyn.app`** (Ink | Trading Journal).
> **Scope**: Research, reverse engineering, architecture audit, and feature mapping only. No `edgebook` source code, CSS, or configuration has been modified.

---

## 1. Reference Website Overview (`https://inklyn.app`)

**Ink (`inklyn.app`)** is a Next.js App Router prop-trading journal and analytics platform built around a dark obsidian canvas (`rgb(5, 5, 5)`), `Geist` typography, floating bottom-dock navigation, and a 7-tab analytics suite (`/stats/*`) paired with a day-first journal (`/days`, `/trades`), prop-firm account/rule/fee tracker (`/accounts`), linked notebook (`inkPad` at `/pad`), macro news calendar (`/news`), and social feed (`inkX` at `/inkx`).

### Inspection Coverage
- **Public routes inspected**: `/`, `/features/journal-analytics`, `/features/prop-firm-accounts`, `/features/inkpad`, `/features/news`, `/tools`, `/tools/will-you-pass`, `/prop-firm-rules`.
- **Authenticated routes inspected** (attached via CDP on `http://localhost:9222` to an active session): `/dashboard`, `/trades`, `/days`, `/stats`, `/stats/behaviour`, `/stats/what-if`, `/stats/discipline`, `/stats/prop`, `/strategies`, `/stats/tags`, `/accounts`, `/journal/new`, `/pad`, `/news`.
- **Uninspected / Gated**:
  - Initially the account had 0 trades; we subsequently created a demo prop account (`Topstep 50K eval #1`) via `/accounts/new` and logged 1 demo trade (`+$500.00` / `+2.00R`) via `/journal/new` to inspect the full populated `/dashboard`, `/trades`, `/accounts`, and `/import` flows.
  - `/stats/*` tabs continue to display Ink's 138-trade sample dataset until 50 trades are logged. `/page` (`inkLink`) was not opened; `/inkx` showed the `@handle` onboarding step.

### Account Creation (`/accounts/new` — 4-Step Wizard)
1. **Step 1 (`Firm`)**: Searchable 22-firm grid (`Futures 16`, `Forex 10`, `All 22`, `$ Personal account`, `My firm isn't listed`), showing trader count, plan chips, drawdown type, daily loss range, and min days.
2. **Step 2 (`Plan & size`)**: Plan tabs (e.g. `Combine`, `XFA`, `Custom`), `Evaluation` / `Funded` toggle, and size cards (`$50K`, `$100K`, `$150K`) with `Log as evaluation` / `Log as funded`.
3. **Step 3 (`Rules`)**: Left column displays editable preset rules (`Profit target`, `Max loss`, `Daily loss`, `Max size`, `Consistency`, `Min days`) with source date; right column renders live pass/fail summary (`Starts at $50,000`, `Passes at $53,000`, `Fails at $48,000`) and `"Accept [Firm]'s rules"`.
4. **Step 4 (`Details`)**: `Name` (with quick chips), optional `Account number`, `Balance` (`New` vs `Already trading` with `Current max-loss floor` & `Days traded so far` + double-count warning), `How many` (bulk-create N identical accounts), optional `Eval fee`, and `Trades come in` (`Import a file` vs `Log by hand`).

### Trade Recording (`/journal/new` & `/import`)
- **Manual Trade Entry (`/journal/new`)**:
  - Header toggles: `Result | Exact fills` + date picker.
  - **Left Card 1 (`The trade`)**: `Long | Short`, instrument pill with point value (`ES $50/pt`), account pill, `Result, before fees` (`$ | pts`, `+/-`, numeric input, and **R quick-buttons** `+3R, +2R, +1R, BE, -0.5R, -1R`), `Contracts`, `Entry · ET` (`Now`, auto-classifies session), `Exit · optional` (`+ Add exit time` unlocks `Avg hold`), `Fees · round trip`, and `Risk · sets 1R` (`$100, $250, $500, Other, Skip`).
  - **Left Card 2 (`Journal it · Optional · 3 taps`)**: Auto-detected `Session`, `Grade` (`A+, A, B, C, D`), `Setup`, `Tags`, `Note`, auto-evaluated `Rules filled by Ink`, and `Chart` (`Paste a chart ⌘V` or `Paste link`).
  - **Right Column (Live Impact Preview)**: `"Today with this trade"` (trade # of day, net trade/day P&L, R, points, `% account`, mini trade-by-trade chart) and `"[Account] after this"` (new balance, fail floor, room to fail, daily stop remaining, `"Adds to X of 8 stats"`).
- **CSV / Broker Import (`/import`)**: 3-step flow (`1. Where is the file from?` — Tradovate Performance/Orders, TopstepX, Any other platform column-mapper, MetaTrader 5 Beta; `2. Into which account?`; `3. Drop the file` with timezone selector & duplicate check).

### Populated `/dashboard` Layout
- **Top Hero**: Greeting + NY time/session (`Mon, Dec 7 · 5:13 ET · pre-market`), account switcher, `Today | Week | Month | All`, big P&L (`$ · R · %`), `1W · 0L`, `Best day`, `Worst`, `Journaled X of Y days`, and full-width `hv-curve` SVG (`1368×190`).
- **3-Column Middle Row**: `Your edge` (10-trade progress bar), `Balance` (live balance, room to max loss, trailing floor explanation, daily stop reset countdown), `Today` (session clock `6pm–5pm ET`, `PLAN`, `RULES`, `TRADES`, `NEXT NEWS` macro alert).
- **Lower Row**: `Your shape` (`v3-radar` SVG `506×440`, `viewBox="-230 -200 460 400"`) + `Trading calendar`.

### Fundamental Implementation & Data Flow (`inklyn.app` Observed Network)
- **Mutations**: Next.js App Router **Server Actions** (`POST /journal/new` with `next-action` header).
- **Database & Feature Gating**: **Supabase** (`*.supabase.co/rest/v1/`):
  - Feature entitlements via RPC: `POST /rest/v1/rpc/has_feature`
  - Notifications & presence: `POST /rest/v1/rpc/unread_notification_counts`, `POST /rest/v1/rpc/usage_heartbeat`
  - Analytics events: `POST /rest/v1/product_events`
- **Settings (`/settings`)**: Organized into `Account` (Google auth + 2 GB media storage), `Preferences`, `Notifications`, `Trading` (`Sessions`, `Daily limits`, `Rules checklist`), `inkX` (`Profile`, `Privacy & messages`, `Chats`), `Help`, and `Danger zone`.
- **Contrast with `edgebook`**: `edgebook` intentionally uses **client-first IndexedDB (`idb-keyval`) + Google Drive (`drive.file`)** with Zustand (`useApp`), so all Ink features mapped into `edgebook` must run purely on `useApp().entries`, `plans`, `dayLogs`, and `challenges` without Supabase.

---

## 2. Existing Project Architecture (`edgebook`)

**`edgebook`** (`/Users/nandigamkanakeswararao/pictures/ox-test`) is a **Next.js 15.3.3 / React 19.1.0 / TypeScript 5.8.3 / Tailwind CSS v4** trading journal, prop-firm lab, practice matrix, and TradingView-style backtesting workspace.

### Tech Stack & Entry Points
- **Root**: `src/app/layout.tsx` (loads `@fontsource-variable/inter/opsz.css`, `@fontsource-variable/jetbrains-mono`, `@fontsource/instrument-serif`, `src/app/globals.css`, anti-flash `edgebook.theme` script, `<Toaster />`).
- **Workspace Shell**: `src/app/(workspace)/layout.tsx` + `src/app/(workspace)/template.tsx` (`useBootstrap()`, `Sidebar` ≥1280px, `TabletRail` 768–1279px, `MobileTopBar` + `BottomTabs` <768px, `EntryFormModal`, `Minato` AI assistant, `motion.div` route transitions).
- **Existing Routes**: `/dashboard`, `/feed`, `/lessons`, `/journal`, `/calendar`, `/progress`, `/roadmap`, `/practice`, `/practice/weekly`, `/lab`, `/backtesting`, `/backtesting/create`, `/backtesting/session`, `/friends`, `/challenges`, `/minato`, `/review/[id]`, `/compare/[id]`, `/settings`, `/dev/ui`.
- **Data Flow**:
  `UI Component` → `Zustand Store (useApp in src/lib/store.ts / useUi in src/lib/ui-store.ts / useBacktest in src/lib/backtesting/store.ts)` → `services/storage.ts` (immediate IndexedDB write via `idb-keyval` + `localStorage` mirror + `JournalWriteQueue` with tombstones) → `Next.js API Route (src/app/api/drive/*)` → `src/lib/server/drive.ts` (Google Drive REST API `EdgeBook/` folder) → `SyncStatusInfo` & store update → UI re-render.
  - **Important**: `edgebook` does **not** use Supabase; local dev auth uses `LocalAuthProvider` (`edgebook.users` / `edgebook.session`) + `IdbDataStore`.
- **Charting Libraries Installed**:
  - `lightweight-charts` (`^5.2.1`) — used in `src/components/backtesting/chart.tsx` and `src/components/feed/replay-canvas.tsx`.
  - `recharts` (`^2.15.3`) — used in `src/components/charts/daily-bars.tsx`.
  - **Custom SVG + `motion/react` + `ResizeObserver`** — used in `src/components/charts/equity-curve.tsx` (`EquityCurve`), `src/components/charts/winrate-donut.tsx` (`WinRateDonut`, `DrawdownMeter`), `src/components/review/review-charts.tsx` (`SessionCurve`), `src/components/practice/weekly-charts.tsx`.

---

## 3. Feature Inventory & Page-by-Page Analysis

| Reference Route | Key Features Observed | Classification | Target in `edgebook` |
|---|---|---|---|
| `/dashboard` | Onboarding checklist, floating bottom dock (`Dashboard`, `Journal`, `Stats`, `Accounts`, `Apps`, `+`), account pill, `Hide balances` toggle, `Appearance (A)` | **REUSE / EXTEND** | `src/app/(workspace)/dashboard/page.tsx`, `src/components/shell/nav.tsx` (keep `edgebook` Sidebar/Rail/BottomTabs; optionally add balance-privacy toggle) |
| `/trades` & `/days` | `Trades` \| `Days` view toggle, `List` \| `Gallery` mode, 3-step onboarding checklist, weekly Mon–Fri plan-to-review strip, streak counter, `All / Planned / Reviewed / To review` filter | **EXTEND** | `src/app/(workspace)/journal/page.tsx`, `src/components/journal/journal-model.ts`, `src/app/(workspace)/calendar/page.tsx` |
| `/stats` (Overview) | `What Ink noticed` insight banner, 7-tab sub-nav (`Overview`, `Behaviour`, `What if`, `Discipline`, `Prop`, `Strategies`, `Tags`), `$` \| `R` unit toggle, window selector (`Last 42 trading days`), `sv3-ldr` equity/drawdown ladder SVG, 10 slice tabs (`Day`, `Session`, `Time`, `Symbol`, `Frequency`, `Hold time`, `Size`, `Month`, `Week of month`, `Side`) | **EXTEND / NEW** | `src/app/(workspace)/progress/page.tsx`, `src/components/charts/equity-curve.tsx`, `src/lib/stats.ts` |
| `/stats/behaviour` | Post-loss wait-time impact (`Back in under 5m: -1.02R` vs `5-15m: +0.29R`), trade-of-day expectancy (`4th trade`), hold-duration curve, post-streak expectancy (`4` `<canvas>` charts + `ddsh` SVGs) | **NEW** | New sub-view/tab under `/progress` + pure computation helper in `src/lib/stats.ts` |
| `/stats/what-if` | Interactive rule-replay toggles (`Stopping at Never down or +$500`, max daily loss, max trades/day) showing counterfactual P&L curve (`hc2` SVGs `700x360`, `300x138`) | **NEW** | New sub-view under `/progress` using `EquityCurve` overlay or SVG dual-curve |
| `/stats/discipline` | Kept vs broken rule-day averages (`+$94` vs `-$68`), pre/post rule-break trade expectancy, note-completion rate on red vs green days | **EXTEND** | `src/app/(workspace)/progress/page.tsx` + `src/lib/types.ts` (`TradeReflection`, `NoTradeLog`) |
| `/stats/prop` & `/accounts` | Prop firm presets (22 firms), eval career stats (`Net from props`, `Pass rate`, `Days to pass`, `Paid to firms`, `Payouts`), `Fee tracker`, `Prop firms` directory | **REUSE / EXTEND** | `src/app/(workspace)/lab/page.tsx`, `src/components/lab/accounts-view.tsx`, `src/components/lab/fee-tracker-view.tsx`, `src/lib/prop-presets.ts`, `src/lib/prop-rules.ts`, `src/lib/fee-ledger.ts` |
| `/strategies` & `/stats/tags` | Strategy table with `Net R / trade`, `Win %`, `Trades`, breakdown by day/tag; Tag win-rate × R matrix (`#Calm`, `#Moved stop`, `#Revenge trade`) with `120x48` sparklines | **EXTEND** | `src/lib/tagging/`, `src/components/lessons/`, `src/app/(workspace)/progress/page.tsx` |
| `/pad` (`inkPad`) | Daily note auto-linked to today's trades, Playbook Setups/Rules/Mistakes auto-folders, Graph/Playbook map, templates (`Pre-market plan`, `Post-session review`) | **EXTEND** | `src/app/(workspace)/lessons/page.tsx`, `src/components/lessons/writer.tsx`, `src/app/(workspace)/roadmap/page.tsx` |
| `/news` | Weekly macro calendar (`High`/`Medium`/`Low`/`Holidays`, currency filter, `ET`/`GMT+5:30` toggle) + personal P&L on news days | **EXTEND** | `src/app/api/minato/news/` + new/extended widget in `/dashboard` or `/calendar` |
| `/tools/will-you-pass` | Client-side 1,000-run Monte Carlo prop-eval pass-odds simulator (`tlFan` SVG `760x320`) + sensitivity deltas | **NEW** | `src/components/lab/` (e.g., `/lab` pass-odds simulator modal/tab reusing `src/lib/prop-presets.ts`) |
| `/inkx` & `/page` | Social channels / DMs / shareable P&L cards | **UNKNOWN** | `src/app/(workspace)/feed/page.tsx`, `src/app/(workspace)/friends/page.tsx` |

---

## 4. Chart & Visualization Specifications (Summary)

1. **Equity & Drawdown Curve (`/`, `/stats`)**:
   - **Ink Implementation**: Custom SVG (`eqsvg` `viewBox="0 0 760 200"` on `/`; `sv3-ldr` `909×420` on `/stats`) with 4 horizontal gridlines, gradient area fill, and timeframe tabs (`30D`, `90D`, `1Y` / `Last 42 trading days`).
   - **`edgebook` Mapping**: **REUSE/EXTEND** `src/components/charts/equity-curve.tsx` (`EquityCurve` already supports Fritsch–Carlson monotone cubic paths, gradient fill, ≤3 gridlines, keyboard/pointer scrub, and `motion/react` `pathLength` draw-in). Add `$` \| `R` unit toggle and optional secondary counterfactual curve for `What if`.
2. **Behavioural Bar/Line Charts (`/stats/behaviour`, `/stats/discipline`, `/strategies`)**:
   - **Ink Implementation**: HTML5 `<canvas>` elements (`679×340`, `679×260`, `564×340`) inside `.sv3-pc` containers, plus `ddsh` (`viewBox="0 0 100 120"`) and `766×240` SVG.
   - **`edgebook` Mapping**: **REUSE** `recharts` (`DailyBars` pattern in `src/components/charts/daily-bars.tsx`) or `EquityCurve` SVG primitives rather than raw Canvas 2D, so `edgebook` maintains consistent theme tokens (`var(--profit)`, `var(--loss)`, `var(--line)`) and accessibility.
3. **Time-of-Day Radar (`/`)**:
   - **Ink Implementation**: Custom SVG (`rad`, `viewBox="0 0 300 300"`, 6 nested polygons) plotting win rate by entry time (`9:30`–`13:30`).
   - **`edgebook` Mapping**: **NEW** lightweight SVG/Recharts `RadarChart` component under `src/components/charts/` if desired, or horizontal bar breakdown by session/time.
4. **Monte Carlo Pass-Odds Fan (`/`, `/tools/will-you-pass`)**:
   - **Ink Implementation**: Custom SVG (`mcs` `viewBox="0 0 300 150"` with 60 replay paths; `tlFan` `viewBox="0 0 760 320"` with target/floor reference lines and 28 sample paths of 1,000 runs).
   - **`edgebook` Mapping**: **NEW** pure TypeScript Monte Carlo engine (`src/lib/lab/monte-carlo.ts`) + SVG fan chart (`src/components/lab/pass-odds-fan.tsx`) fed by `src/lib/prop-presets.ts` rules.
5. **Tag / Strategy Sparklines (`/`, `/stats/tags`)**:
   - **Ink Implementation**: Compact inline SVGs (`viewBox="0 0 120 48"` on `/stats/tags`, `viewBox="0 0 200 56"` on `/`).
   - **`edgebook` Mapping**: **NEW** minimal `<Sparkline />` SVG helper in `src/components/charts/`.

---

## 5. Non-Negotiable Design Preservation Rules

- **Keep `edgebook` Theme & Tokens**: Light (`--canvas: #f7f4ee`, `--surface: #fcfaf5`, `--line: #e7e1d4`, `--ink: #26221a`, `--gold: #8c6d2e`) and Dark (`--canvas: #0b0b0e`, `--surface: #131317`, `--line: #26262f`, `--ink: #f4f1ea`, `--gold: #d8b36a`). Do **not** replace `edgebook` with `inklyn.app`'s `#050505` / `Geist` palette.
- **Keep `edgebook` Typography & Borders**: `Inter Variable`, `JetBrains Mono Variable` (`.num` tabular-nums), `Instrument Serif`; `.panel` (`1px solid var(--line)`, `14px` radius) and `.lb-card` (`20px` radius).
- **Keep `edgebook` Architecture**: Zustand (`useApp`) + IndexedDB (`idb-keyval`) + Google Drive sync (`src/lib/server/drive.ts`). Do not add Supabase or rewrite the workspace shell (`Sidebar`, `TabletRail`, `BottomTabs`).
- **Apply Apple-Grade Interaction Quality**: Smooth `motion/react` transitions, `--ease-ios: cubic-bezier(0.32, 0.72, 0, 1)`, subtle staggered reveals, clean whitespace, and `prefers-reduced-motion` support.

---

## 6. Known Limitations & Technical Constraints

1. **Empty Authenticated Account**: `inklyn.app` had 0 user accounts/trades, so `/stats/*` showed sample data and `/journal/new` was gated behind account creation.
2. **Chart Library Internals**: `inklyn.app`'s `/stats/behaviour` `<canvas>` charts are minified production bundles; exact internal library (custom Canvas 2D vs Chart.js) was not decompiled, though DOM inspection confirmed raw `<canvas>` without `lightweight-charts` branding/DOM wrappers.
3. **Existing Uncommitted Changes in `edgebook`**: `git status` shows active work-in-progress in `src/components/lab/*`, `src/lib/prop-presets.ts`, `src/lib/prop-rules.ts`, `src/lib/fee-ledger.ts`, and `src/components/shell/account-switcher.tsx`. Future tasks must build cleanly on top of these existing prop-firm modules rather than duplicating them.
