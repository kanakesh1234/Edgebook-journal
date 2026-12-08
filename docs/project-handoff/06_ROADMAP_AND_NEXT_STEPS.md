# Roadmap & Next Steps (Steps 2–8)

Implementation MUST proceed **one step at a time**, collaboratively aligning layout, UX behavior, and edge cases with the user before writing code for any upcoming step.

---

## 1. Immediate Pre-Step-2 Checklist

Do **not** begin Step 2 until all three gates clear:

1. **User Manual Browser Review of Step 1:** Wait for the user's inspection report covering both Obsidian & Warm Paper themes, desktop/tablet/mobile responsiveness, `AccountSwitcher`, `Trading Lab` Command Centre + scroll-blur transitions, `FeeTrackerView`, `Backtesting` navigation, and console/runtime behavior. Address any discovered polish or regression items first.
2. **Clarified `America/New_York` Timestamp Input Audit:** Inspect manual trade/plan timestamp creation flows (`entry-form-modal.tsx`, `plan-trade-flow.tsx`, etc.) so any user-entered timestamp entered from non-NY locations (such as `7:30 PM IST`) is converted from its true source timezone -> canonical UTC instant -> `America/New_York`, while date-only calendar values stay decoupled.
3. **Explicit User Go-Ahead:** Receive explicit confirmation to start planning and implementing Step 2.

---

## 2. Multi-Step Adaptation Roadmap (Steps 2–8)

### Step 2 — Home (`Dashboard`) Overhaul
- Hero metric card with seamless `$` / `R` / `%` unit toggle and clear metric breakdown.
- Dedicated Balance / Floor drawdown cushion card & Daily Stop telemetry (respecting scoped account vs. separate non-merged balances when `All Accounts` is active).
- Interactive **Needs You** triage alerts (consistency warnings, approaching daily loss/drawdown thresholds, upcoming subscription renewals, untagged/unreviewed items).
- **Your Shape** 6-spoke execution radar visualization.
- **30-minute Session Dial** intraday edge clock mapped strictly in `America/New_York`.
- Goal progression rings & upgraded Dashboard Calendar view.
- *Prerequisite from Step 1:* Leverages `buildAccountEvaluation`, `computeDailyLossStatus`, `computeConsistency`, `sortAccountsByProximity`, `nyHour`, `sessionDateOf`, and `primaryChallengeId`.

### Step 3 — Journal "Days" Workflow (`Plan -> Trade -> Review`)
- Structured daily lifecycle wrapping intraday trades inside `Plan -> Trade -> Review`.
- Pre-Open Snapshot Audit capturing planned thesis, daily limits, and active account state before execution begins.
- Planning streaks and streak freezes integrated cleanly without altering existing trade storage.
- *Prerequisite:* Builds on Step 1 session rollovers (`futures` / `cfd` / `calendar`) and Step 2 Home daily telemetry.

### Step 4 — Fast Trade Logging & Review Queue
- Dual logging modes: quick **Result** entry vs. detailed **Exact Fills** breakdown.
- Multi-account copy-trading fan-out (`Also log to ...`) with independent per-account `challengeId` tagging (never auto-assigning old untagged trades).
- Keyboard-driven `J` / `K` rapid trade review queue (`src/app/(workspace)/journal` + entry drawer/modal).

### Step 5 — Deep Analytics Suite
- Multi-view analytics experience: **Overview**, **Behaviour**, **What-If Rule Sandbox** (re-simulating historical fills under alternate prop/personal limits), **Discipline**, **Strategy Edge Finder**, **$ Impact Insights**, and **Tags**.
- *Prerequisite:* Step 1 prop preset definitions + Step 4 fill/review fidelity.

### Step 6 — Economic News Calendar & Rule Overlays
- Integrated high-impact economic news calendar calibrated in `America/New_York`.
- Configurable **`FLAT ±N min`** pre/post-release guardrail overlay for prop accounts and strategy review.
- News-Day Minute Statistics analyzing P&L and win-rate behavior around scheduled releases.

### Step 7 — Psychology & Connected Notes Workspace
- Reflective psychology pillars inspired by Inkpad help concepts:
  - **Your Why** (anchor statement & long-term motivation)
  - **When the Day Turns** (tilt mitigation protocol & drawdown recovery scripts)
  - **Letters to Yourself** (milestone/emotional correspondence)
- First-class **`[[Note Links]]`**, connected Daily Notes, and relational note graph connecting trades, lessons, and days.

### Step 8 — Global Polish, Privacy & Share Cards
- **Breakeven Band** visualization thresholds across P&L summaries.
- **`Mask $`** instant monetary privacy toggle for streaming, screenshots, or public review (while keeping `R` / `%` legible).
- **Earned Milestones** celebration states tied to real verified progress.
- **Quiet Sound** optional subtle tactile audio feedback.
- **P&L Share Studio** generating clean, theme-faithful Obsidian / Warm Paper performance cards.

---

## 3. Collaborative Decision Points Still Open for Future Steps

Before coding each future step, surface visual structure, state migrations, and edge cases cleanly and ask the user to decide whenever multiple UX choices exist—especially for:
- Exact radar spokes and Goal ring targets in Step 2.
- How `Days` relates visually to the existing `/journal` trade table vs. a dedicated toggle/view in Step 3.
- Storage/schema placement for `Also log to` copy-trade link groups in Step 4 and `[[Note Links]]` graph storage in Step 7.
- External data source / offline caching strategy for the Economic News Calendar in Step 6.
