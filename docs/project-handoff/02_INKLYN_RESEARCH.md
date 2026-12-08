# Inklyn (`inklyn.app`) Research & Adaptation Map

This document summarizes what was verified during the deep inspection of `https://inklyn.app` ("Ink"), distinguishes publicly observed facts from uninspected authenticated internals, and documents what EdgeBook adapted, postponed, or deliberately excluded.

---

## 1. Inspection Scope & Epistemic Boundaries

### Directly Inspected (Publicly Accessible)
- Root landing HTML & React Server Components (RSC) payload (`https://inklyn.app`)
- `/sitemap.xml` (447 indexed public URLs) & `/robots.txt`
- `/pricing`
- Feature showcases:
  - `/features/journal-analytics`
  - `/features/prop-firm-accounts`
  - `/features/news`
  - `/features/inkpad`
  - `/features/inkx`
- Public interactive calculators (`/tools`):
  - `/tools/will-you-pass`
  - `/tools/eval-worth`
  - `/tools/rule-checker`
  - `/tools/consistency`
  - `/tools/trailing-drawdown`
- 40 Help Center articles under `/help/...`, notably `/help/accounts-and-prop-rules/firm-presets` (88 KB structured rule catalog covering **22 prop firms and 825 verified plans**)
- 2 high-resolution product screenshots from the landing payload:
  - `/landing/silk/menu-accounts.webp`
  - `/landing/silk/menu-fee-tracker.webp`

### Unknown / Not Directly Inspected (Authenticated App Routes)
Per Inklyn's `robots.txt` and login wall, authenticated application routes were **never logged into or directly inspected in a browser**:
`/dashboard`, `/journal`, `/days`, `/news`, `/stats`, `/accounts`, `/prop-firms`, `/strategies`, `/certificates`, `/cards`, `/settings`, `/trades`, `/import`, `/profile`, `/export`.

All understanding of those authenticated screens derives strictly from Inklyn's public Help documentation, feature marketing copy, calculator logic, and the two public `.webp` screenshots—not from inspecting Inklyn's live authenticated DOM or client bundles.

---

## 2. Verified Inklyn Capabilities & UI Patterns

### Interaction & Visual Refinement
- **Frosted Glass Popovers & Switchers:** Compact header/sidebar account switcher opening a rounded, translucent popover with segmented tabs (`All`, `Funded`, `Evals`, `Archived`), instant proximity-to-breach sorting, amber highlight when drawdown reaches `>= 80%` utilization, and `/` keyboard activation.
- **Quiet Hierarchy:** High whitespace discipline, subtle 1px hairline borders, calm typography separating narrative prose/headers from monospace numerical telemetry, and progressive disclosure so daily views stay uncluttered.
- **Step Crossover Analytics:** Fee Tracker charts showing cumulative costs vs. cumulative payouts as step curves highlighting exact `breakEvenDate`.

### Prop-Firm Rule Engine (Verified Help Docs & Preset Catalog)
- **22 Firms / 825 Plans:** Granular rule matrices including `sessionClock` (`calendar`, `futures`, `cfd`), EOD vs. intraday/trailing drawdown mechanics, `lockLevelDelta` upper cap vs. hard floor, `payoutLocksFloor`, firm-specific `payoutsLowerDrawdownBalance` (true for most firms, false only on gross-profit funded plans such as TradeDay Quick Pay Funded), dynamic daily loss tiers (e.g., Tradeify steps & optional mode), `consistencyLimitPct` + scope + exact boundary rules + warning-only flags, and `minTradingDays` / `minDayProfit`.
- **Verification Timestamps:** Preset metadata verified as of `2026-11-02` (with firm-specific check notes inside Inklyn docs: Apex checked Oct 7, funded payout rules checked Oct 24, other firms checked Oct 23).

### Structured Daily & Analytical Flows (From Help Docs — Targets for Steps 2–8)
- `Plan -> Trade -> Review` daily journaling ("Days") with planning streaks, freezes, and pre-open vs. post-session comparison.
- Home hero switching seamlessly across `$` / `R` / `%` units, 6-spoke execution radar ("Your Shape"), 30-minute Session Dial, and triage alerts ("Needs You").
- Fast trade logging with `Result` vs. `Exact Fills` modes, `Also log to` copy-trading fan-out, and `J` / `K` review queue navigation.
- Deep analytics including What-If Rule Sandbox, `$ Impact Insights`, Strategy Edge Finder, Economic News Calendar with `FLAT ±N min` guardrails, connected `[[Note Links]]` psychology workspace, and P&L Share Studio.

---

## 3. EdgeBook Adaptation Decisions

| Capability / Pattern | Decision | Rationale |
| --- | --- | --- |
| **Account Switcher & `/` Shortcut** | **Adapted (Step 1)** | Eliminates workspace friction; keeps active account health visible across Home, Journal, and Lab |
| **825-Plan Prop Preset Engine & Payout Rules** | **Adapted (Step 1)** | Replaces generic challenge sliders with accurate, firm/plan-verified rules |
| **Fee & Break-Even Tracker** | **Adapted (Step 1)** | Traders need real prop ROI (`payouts - all eval/reset/activation/subscription fees`), not isolated trade P&L |
| **Spatial Command Centre (`Trading Lab`)** | **Adapted (Step 1)** | Matches Apple-inspired spatial UX depth requested by user while preserving EdgeBook's Obsidian / Warm Paper tokens |
| **Home Dashboard Overhaul** | **Planned (Step 2)** | `$`/`R`/`%` hero, Daily Stop, Needs You, 6-spoke radar, 30-min dial, upgraded Calendar |
| **Days (`Plan -> Trade -> Review`)** | **Planned (Step 3)** | Builds disciplined daily preparation and post-market reflection loop |
| **Fast Logging & `J/K` Queue** | **Planned (Step 4)** | Speeds up high-frequency logging & multi-account copy-trade mirroring |
| **Deep Analytics & What-If Sandbox** | **Planned (Step 5)** | Evaluates rule changes against historical fills before risking real capital |
| **News Calendar & `FLAT ±N min`** | **Planned (Step 6)** | Measures exact performance around high-impact releases |
| **Connected Notes (`[[Links]]`) & Psych** | **Planned (Step 7)** | Links tilt triggers, letters, and narrative notes directly to trades/days |
| **Privacy & Share Studio** | **Planned (Step 8)** | `Mask $`, Breakeven Band, milestones, and exportable share cards |
| **`inkX` Public Social Feed** | **Excluded** | EdgeBook already has dedicated `Feed` (`/feed`) and `Friends` (`/friends`) destinations |
| **Wallpaper / Smoke Aesthetic Skins** | **Excluded** | Violates EdgeBook's signature Obsidian (`#0b0b0e`) and Warm Paper (`#f7f4ee`) theme constraint |
| **Obsidian Vault Importer** | **Excluded** | Out of scope unless explicitly requested later |
| **Unifying Backtesting into Trading Lab** | **Excluded** | Backtesting stays an independent top-level sidebar destination (`/backtesting`) |
