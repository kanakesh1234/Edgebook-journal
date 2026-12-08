# 05 — Open Questions & Decisions

The following items require user confirmation before or during specific implementation subtasks. They are grouped concisely so you can answer them in small batches.

---

### Q-01: Primary Navigation Placement for New Analytics & Prop Tools
- **Unclear Requirement**: `inklyn.app` uses a bottom floating dock (`Dashboard`, `Journal`, `Stats`, `Accounts`, `Apps`). `edgebook` uses a left `Sidebar` (`Home`, `Feed`, `Lessons`, `Journal`, `Practise`, `Trading Lab`, `Backtesting`, `Friends`) + `BottomTabs` on mobile. Should the Ink-inspired `Stats` 6-tab suite live inside `/progress`, or be promoted/renamed in `NAV_ITEMS`?
- **Why It Matters**: Affects route structure, `src/components/shell/nav.tsx`, and user navigation muscle memory.
- **Possible Approaches**:
  1. *(Recommended)* Keep `edgebook`'s `Sidebar` untouched and place the 6-tab analytics suite inside `/progress` (and the Pass-Odds simulator inside `/lab`).
  2. Add a dedicated `/stats` route alias or rename `Progress` in `NAV_ITEMS`.
- **Affected Files / Subtasks**: `TASK-05`, `TASK-06`, `src/app/(workspace)/progress/page.tsx`, `src/components/shell/nav.tsx`.
- **Blocked**: **Yes** (for `TASK-05` routing/label decision; `TASK-01`–`TASK-04` are unblocked).

---

### Q-02: Sample-Data Preview When User Has Few Trades
- **Unclear Requirement**: On `inklyn.app`, `/stats/*` displays a 138-trade `"Example"` dataset with a progress bar (`"0 of 50 logged · 50 to go"`) until the user logs 50 trades. Should `edgebook`'s `/progress` and `/lab` show a similar sample preview banner when `< 10` trades exist, or show a clean empty state?
- **Why It Matters**: `edgebook` already has `src/lib/seed.ts`; showing sample stats makes `/progress` immediately exploreable for new users, but could confuse users if not clearly badged as sample data.
- **Possible Approaches**:
  1. *(Recommended)* Show a clean empty state by default with a 1-click `"Preview with sample data"` toggle banner.
  2. Automatically render sample data behind an `"Example"` banner until 10+ real trades are logged (matching `inklyn.app`).
- **Affected Files / Subtasks**: `TASK-05`, `TASK-06`, `src/app/(workspace)/progress/page.tsx`.
- **Blocked**: **No** (can default to clean empty state + toggle, or adjust later).

---

### Q-03: Unobserved `inklyn.app` Authenticated Trade Form (`/journal/new`) & `inkX` (`/inkx`)
- **Unclear Requirement**: Because the connected `inklyn.app` account had 0 accounts created, `/journal/new` redirected to `"Create your first account"`, and `/inkx` / `/page` (`inkLink`) were not inspected. Are there specific features from `inkX` or Ink's trade-entry modal you want ported, or should `edgebook` keep its existing `EntryFormModal` and `/feed`?
- **Why It Matters**: Prevents guessing unobserved authenticated forms or social features.
- **Possible Approaches**:
  1. *(Recommended)* Keep `edgebook`'s existing `EntryFormModal` and `/feed`, and focus implementation on `TASK-01` through `TASK-09`.
  2. Create a test prop account on `inklyn.app` and re-inspect `/journal/new` and `/inkx` before touching journal entry UI.
- **Affected Files / Subtasks**: `TASK-08`, `src/components/journal/`.
- **Blocked**: **No** (for `TASK-01`–`TASK-09`).

---

### Q-04: `inkPad` Notes & Graph Integration Scope
- **Unclear Requirement**: `inklyn.app` has `inkPad` (`/pad`) with daily notes auto-linked to trades, auto-folders for Setups/Rules/Mistakes, and a Playbook Graph. `edgebook` already has `/lessons` (`src/components/lessons/writer.tsx` using TipTap) and `/roadmap`. Do you want `inkPad`-style auto-linked daily trade summaries added to `/lessons` or `/journal`?
- **Why It Matters**: Determines whether a future `TASK-10` is needed for TipTap daily-note auto-linking.
- **Possible Approaches**:
  1. Defer `inkPad` graph/auto-linking to a Phase 2 after `TASK-01`–`TASK-09`.
  2. Add a `"Today's Trades"` auto-embed block inside `src/components/lessons/writer.tsx`.
- **Affected Files / Subtasks**: `src/app/(workspace)/lessons/`, `src/components/lessons/writer.tsx`.
- **Blocked**: **No** (outside `TASK-01`–`TASK-09` scope).

---

### Q-05: Macro News Calendar Integration (`/news`)
- **Unclear Requirement**: `edgebook` already has `src/app/api/minato/news/route.ts`. Should Ink's `/news` pattern (weekly currency/impact filter + personal P&L on news days) be surfaced as a card on `/dashboard` / `/calendar`, or kept inside Minato?
- **Why It Matters**: Determines if a dedicated `/news` widget subtask should be added.
- **Possible Approaches**:
  1. *(Recommended)* Add a compact "This Week's High-Impact Releases" strip to `/calendar` or `/dashboard` using existing `/api/minato/news`.
  2. Keep news inside Minato chat only.
- **Affected Files / Subtasks**: `src/app/(workspace)/calendar/page.tsx`, `src/app/(workspace)/dashboard/page.tsx`, `src/app/api/minato/news/`.
- **Blocked**: **No**.
