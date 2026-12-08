# Confirmed Product Decisions & Hard Constraints

All items below were explicitly reviewed and approved by the project owner prior to completing Step 1. Future agents MUST follow these decisions and never reverse them without explicit user approval.

---

## 1. Navigation, Sidebar & Mobile Placement

1. **Sidebar Order (`src/components/shell/nav.tsx`):**
   - Structure MUST be: **Brand Header -> Add Trade button -> Active Account Switcher -> Main Navigation -> Footer (`Settings`, `Theme`, `Profile`, `Sign out`)**.
   - The legacy bottom `JourneyCard` is permanently removed; its role is superseded by the Active Account Switcher.
2. **Account Switcher Behavior:**
   - Displays active account name, status indicator, available drawdown room, and compact progress bar.
   - Opens a frosted glass popover supporting `All`, `Funded`, `Evals`, and `Archived` filters.
   - Sorts accounts by **proximity to their failure/breach limit**.
   - Visually highlights accounts at **>= 80% drawdown utilization**.
   - Includes **All Accounts** scope and **New Account** shortcut (`/lab#accounts-new`), plus `Manage all accounts ->` (`/lab#accounts`).
   - Supports `/` keyboard shortcut without hijacking focused text inputs or competing with page-level search inputs.
3. **Mobile Account Switcher Placement (Approved Decision #1):**
   - Rendered in **BOTH**:
     - `MobileTopBar` as a compact pill (`variant="mobile-pill"`) for one-tap access.
     - `MenuSheet` (`variant="menu"`) as a secondary access row.
   - Both drive the exact same global `primaryChallengeId` Zustand state.
4. **Backtesting Placement & Independence (Approved Decision #2):**
   - Placed in the desktop sidebar **immediately after `Trading Lab` and before `Friends`**.
   - Mobile `BottomTabs` MUST remain unchanged: `Home`, `Feed`, `+` (`Add Trade`), `Journal`, `Practise`.
   - `Trading Lab` and `Backtesting` remain accessible on mobile through `MenuSheet`.
   - Backtesting MUST remain an independent destination (`/backtesting`, `/backtesting/create`, `/backtesting/session`) with its existing replay engine and saved sessions intact—never collapsed inside Trading Lab.

---

## 2. Trading Lab Redesign (Spatial Command Centre)

- Avoid conventional flat top tabs.
- Landing on `/lab` opens a full-viewport **Overview Command Centre** (active account health, core telemetry, `Needs You` alerts, progress, drawdown room, Backtesting callout) backed by scroll-linked motion (`useScroll` + `useTransform` fading/scaling/blurring into **Spatial Hub** portals: `Accounts`, `Fee Tracker`, `Playbook`).
- Clicking into `Accounts`, `Fee Tracker`, or `Setups/Playbook` transitions smoothly into that workspace while surfacing a floating glass capsule (`lab-glass-capsule`) to return to Overview or jump across views.
- EdgeBook's fonts (`Inter`, `Instrument Serif`, `JetBrains Mono`) and Obsidian / Warm Paper tokens MUST remain untouched.

---

## 3. Global Scoping, Historical Trades & Payout Rules

1. **All Accounts Global Scope (Approved Decision #3):**
   - Selecting `All Accounts` (`primaryChallengeId === null`) displays trades across all accounts on **Home**, **Journal**, and **Calendar**.
   - P&L and trade statistics aggregate across the filtered dataset.
   - **Critical Invariant:** Individual account balances, drawdown floors, daily loss limits, and account health MUST stay separate and **never** be combined into a single misleading figure.
   - Account currencies must be handled appropriately.
   - Home `Performance` clearly labels when using `Settings -> Starting Equity` as the aggregate starting-equity baseline and includes a `Manage all accounts ->` link to `/lab#accounts`.
2. **Existing Untagged Historical Trades (Approved Decision #4):**
   - Trades missing a `challengeId` remain visible in **All Accounts ONLY** (`scopeToPrimary` excludes them when an individual account is active).
   - Users assign them manually via **Move to account** (`MoveToChallengeModal`).
   - NEVER auto-assign historical untagged trades to whichever account happens to be selected; preserve their original records and timestamps.
3. **Payouts & Funded Account Balances (Approved Decision #5):**
   - Use verified, firm-specific and plan-specific payout rules.
   - Do **not** enable `"Payouts stay in gross-profit balance"` (`payoutsLowerDrawdownBalance === false`) globally—enable it automatically only when a verified firm plan explicitly keeps payouts in gross profit (such as **TradeDay Quick Pay Funded**).
   - Provide a manual override toggle in the account form (`ChallengeForm` / `ChallengeSheet`) for custom setups.
   - Record each payout cleanly once and apply it chronologically from the payout date onward so it updates balance, drawdown floor/cushion, and account net without distorting earlier trading days.

---

## 4. Mandatory Operational & Security Rules

### Strict Git, Branch, Push & Deployment Ban
The project owner manages ALL version control and deployments personally. Any AI assistant or developer working in this workspace MUST NEVER:
- Run `git commit` or create commits
- Push anything to GitHub or any remote repository
- Create or publish remote branches
- Deploy or publish the application
- Upload project files to external services or transfer work outside the local environment

Only perform any of those actions if the user explicitly gives direct authorization for that specific action.

### Clarified `America/New_York` Timezone Standard
- `America/New_York` is the single canonical trading timezone across the entire app regardless of the trader's physical device timezone (e.g., India IST, London GMT/BST).
- **Clarified Conversion Requirement:** User-entered timestamps (e.g., `7:30 PM IST` entered by a trader in India) MUST be interpreted in their true source timezone -> converted to a canonical **UTC instant** for storage -> converted from UTC to **`America/New_York`** for trading-day grouping, daily resets, session clocks (`futures`, `cfd`, `calendar`), drawdown telemetry, analytics, and calendars.
- EST/EDT daylight saving transitions must resolve automatically via `Intl` / IANA `America/New_York`.
- Date-only values must remain decoupled from timestamp conversion so pure calendar dates never shift +/- 1 day.
- Never swap timezone labels without shifting the underlying instant, and avoid double-conversion.
- *Status Note:* Step 1 standardized shared NY display/rollover helpers and preserved `normalizeImportedTimestamp` (`Asia/Kolkata` -> UTC -> NY). Manual entry UI pickers still require a final source-timezone audit before Step 2 (see `04_ARCHITECTURE_AND_IMPLEMENTATION.md` & `06_ROADMAP_AND_NEXT_STEPS.md`).

### Collaborative Process Gate
- Complete manual browser inspection findings on Step 1 MUST be reviewed with the user before starting Step 2 or modifying Step 1 UI behavior.
- Never guess or invent missing requirements; ask explicit questions whenever architectural decisions arise.
