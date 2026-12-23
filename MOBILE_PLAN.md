# Edgebook Mobile Polish Plan (`mobile-polish`)

> **Safety Notice**: Local dev server (`http://localhost:3000`) is connected to **real Google Drive data** (`NANDIGAM` / `Lucid EVAL`). Do **NOT** click Save, Delete, or Sync on real Drive entries without explicit user approval. Never place/edit/cancel real broker or prop-firm trades. Never push or deploy.

**Viewport Matrix**: 375px (iPhone SE / mini), 393px (iPhone 15/16), 430px (iPhone 15/16 Pro Max), plus Landscape (`812x375`) for charts.
**Screenshots Directory**: `docs/mobile-polish/`

---

## 0. Global Mobile Shell, Safe Areas & Shared Primitives
- [x] `MobileTopBar` (`src/components/shell/nav.tsx`): brand/title, Account Switcher pill, Privacy toggle, Minato trigger, Menu avatar button — shortened `/lab` (`Lab`) and `/backtesting` (`Replay`) titles to eliminate truncation at 375px
- [x] `BottomTabs` (`src/components/shell/nav.tsx`): 5-column tab bar (`Home`, `Journal`, `+` Add Trade, `Stats`, `Replay`), safe-area bottom inset, active states, thumb reach
- [x] `MenuSheet` (`src/components/shell/nav.tsx`): full navigation drawer/sheet (Lab, Friends, Settings, Privacy, Theme, Sign out) verified at 375px
- [x] `AccountSwitcher` (`src/components/shell/account-switcher.tsx`): mobile-pill height & touch target bumped, dropdown/sheet verified
- [x] `Modal` primitive (`src/components/ui/modal.tsx`): bottom sheet on `<640px`, reachable close button, `visualViewport` keyboard inset, safe-area padding, no horizontal overflow
- [x] Global CSS (`src/app/globals.css`): no sideways scroll (`overflow-x`), `>=16px` input font-size (no iOS zoom), touch targets `>=44x44px`, compact mobile `.ap-dock` tab strip on `<640px`

## 1. Public & Auth Pages
- [ ] `/` Landing page (`src/app/page.tsx`): not visited while signed in (redirects to `/dashboard`)
- [ ] `/login` Login page (`src/app/login/page.tsx`): not visited (avoided signing out of active Drive session)
- [ ] `/privacy` Privacy page (`src/app/privacy/page.tsx`): not visited in live run
- [ ] `/embed/plan-trade` Embeddable Plan Trade view (`src/app/embed/plan-trade/page.tsx`): not visited in live run

## 2. Dashboard (`/dashboard`)
- [x] Header row: greeting, date, Session dropdown (converted to blurred-backdrop iOS bottom sheet on `<sm` with `min-h-[52px]` rows), Streak/Freeze pill, `Plan trade` CTA (`min-h-[44px]`)
- [x] Equity card: balance, Edge Score ring, timeframe pills (`1W | 1M | All`), equity curve chart, `Analytics →` tap target raised, 2x2 KPI grid (`Win Rate`, `Average Day`, `Drawdown Room`, `To Target`) — verified at 375 / 393 / 430px
- [x] Calendar card: month header, P&L total, prev/next/Today controls raised to `h-11`, Day 10 P&L truncation (`+$...` -> `+$113`) fixed, compact `>=1000` formatting added
- [ ] `StreakFreezeModal` (`src/components/dashboard/streak-freeze-modal.tsx`): not triggered (read-only Drive guardrail)
- [x] Lower dashboard widgets / loading state ("OPENING YOUR JOURNAL") verified at 375px

## 3. Plan & Record + Trade Entry Flows
- [x] **Plan Trade Flow** (`src/components/journal/plan-trade-flow.tsx`)
  - [x] Step 1: **Plan** (opened live at 375/430px; Instrument input raised to `h-10 text-[16px]`, quick chips & `A+ A B C` pills raised to `h-10`, bottom sheet + reachable `X` verified)
  - [ ] Steps 2–6 (**Thought**, **Setup**, **Log trade**, **Chart**, **Review**): **Not clicked through** — Step 1 `Continue` calls `saveDailyPlan()` which writes to live Google Drive data
  - [ ] Plan Intervention (`src/components/journal/plan-intervention.tsx`) & Plans List (`src/components/journal/plans-list.tsx`): read-only guardrail
- [ ] **Add / Edit Trade Modal** (`src/components/journal/entry-form-modal.tsx`): Save/Submit gated on live Drive data
- [x] **Trade Detail / Autopsy Modal** (`src/components/journal/entry-detail-modal.tsx`): mobile header padding refined (`px-6 pt-16 sm:px-9 sm:pt-[68px]`)
- [ ] **Move to Challenge** & **Lesson Links**: write-gated on live Drive data

## 4. Journal (`/journal`) & Related Content Pages
- [x] `/journal` main view: header, `Journal | Lessons | Feed` pills, filters, search, 2-column trade cards, bottom `Mobile AI` / `TerminalBridge` (`Mac | Windows | Linux | Mobile` tabs `min-h-[36px]`, `Copy` CTA `h-10`, fixed `Sync Drive` right-edge clipping with `min-w-0 flex-wrap`) — verified live at 375px
- [ ] `/calendar`, `/review/[id]`, `/compare/[id]`, `/lessons/*`, `/feed`: not individually navigated in live Safari pass

## 5. Analytics (`/progress`) & Practice (`/practice`)
- [x] `/progress` header, account/date filters, sub-tabs (`Overview | Execution | Context | Behaviour` fit cleanly on one row at 375px with `.ap-dock` mobile rules)
- [x] Charts & KPIs verified at 375px (and desktop regression checked)
- [ ] `/practice` & `/practice/weekly`: not individually navigated in live Safari pass

## 6. Trading Lab (`/lab`), Challenges (`/challenges`) & Roadmap (`/roadmap`)
- [x] `/lab` Trading Lab tabs (`Overview | Accounts | Fee Tracker | Playbook` fit cleanly at 375px; `MobileTopBar` title shortened to `Lab`)
- [ ] `SetupSheet`, `ChallengeSheet`, `FeeEntryModal`, `/challenges`, `/roadmap`: creation/edit sheets write-gated on live Drive data

## 7. Backtesting, Concept Engine Teaching Cards & QR Remote
- [x] `/backtesting` Hub / Sessions list & economics verified at 375px (`MobileTopBar` title shortened to `Replay`)
- [ ] `/backtesting/create` Create Session form & pickers: create action writes to live Drive backtests
- [x] `/backtesting/session` Fullscreen Chart Session (Portrait 375px + **Landscape `812x375`**):
  - [x] Top toolbar (`.tv-top` horizontally scrollable on mobile, `.ej-pnl-chip` nowrap), Replay toolbar repositioned above Range bar + `.ej-mobile-dock` (`bottom: calc(74px + max(0px, var(--safe-bottom)))`) with zero overlap
  - [x] Drawing toolbar (`Trend line` floats cleanly above Replay bar)
  - [x] Mobile sheet (`mobile-sheet.tsx`): left-aligned `.ej-sheet-row` labels + added reachable `36x36` circular `X` close button, verified live
  - [x] **Teaching Cards / Concept Engine** (`concepts-menu.tsx`, `concept-learn-popover.tsx`): verified in Portrait + Landscape (`812x375`); added `max-h-[calc(100dvh-116px)] overflow-y-auto` so cards scroll cleanly above Replay bar in Landscape, bumped `X` (`h-9 w-9`) and `Show me another example` (`min-h-[42px]`) touch targets
  - [ ] **QR Sync Popover** (`qr-sync-popover.tsx`) & `/backtesting/remote`: not paired with a second physical phone in this run
- [x] `/backtesting/detail` Session Results & detail: Consistency Rule banner stacked cleanly on mobile with full-width `min-h-[44px]` `Continue on Charts` button — verified live at 375px

## 8. Social, AI & Settings
- [x] `/friends` Friends page verified cleanly at 375px
- [x] `Minato` mobile drawer (`src/components/ai/minato.tsx`) verified cleanly at 375px (full-height bottom sheet, drag handle, reachable `X`)
- [x] `/settings` Settings page verified cleanly at 375px (read-only inspection)

## 9. Final Verification
- [x] Phone walkthrough across Dashboard, Plan Trade Step 1, Journal + Mobile AI, Analytics, Trading Lab, Backtesting Hub/Detail/Session + Teaching Cards, Friends, Minato, Settings at 375 / 393 / 430px + Landscape
- [x] Desktop regression check (`>=1280px`) verified on Dashboard & Analytics
- [x] `npm run typecheck` passed with 0 errors
- [x] Before/after screenshots saved in `docs/mobile-polish/` & final report delivered
