# 03 — AGY Execution Guide

This guide instructs future AI agents executing the subtasks in `02_IMPLEMENTATION_SUBTASKS.md` inside **`edgebook`** (`/Users/nandigamkanakeswararao/pictures/ox-test`).

---

## 1. Project & Documentation Structure

### `edgebook` Key Directories
- `src/app/(workspace)/`: Authenticated pages (`dashboard`, `journal`, `calendar`, `progress`, `lab`, `backtesting`, `lessons`, `practice`, `feed`, `friends`, `settings`).
- `src/components/`: Feature components (`charts/`, `dashboard/`, `journal/`, `lab/`, `progress/`, `shell/`, `ui/`).
- `src/lib/`: Domain types (`types.ts`), Zustand stores (`store.ts`, `ui-store.ts`), pure math/stats (`stats.ts`, `format.ts`, `tz.ts`, `prop-presets.ts`, `prop-rules.ts`, `fee-ledger.ts`), persistence (`services/storage.ts` -> IndexedDB + Google Drive API `src/app/api/drive/*`).
- `tests/`: Node native TypeScript test suites (`tests/run-all.ts`).

### Reverse-Engineering Documentation (`docs/inklym-reverse-engineering/`)
1. `01_PROJECT_BLUEPRINT.md` — Full technical overview, feature mapping (`REUSE` / `EXTEND` / `NEW` / `UNKNOWN`), and constraints.
2. `02_IMPLEMENTATION_SUBTASKS.md` — Dependency-ordered implementation tasks (`TASK-01` through `TASK-09`).
3. `03_AGY_EXECUTION_GUIDE.md` — This execution protocol.
4. `04_REFERENCE_VISUAL_SPECIFICATIONS.md` — Observed dimensions, typography, layout grid, and screenshot inventory.
5. `05_OPEN_QUESTIONS_AND_DECISIONS.md` — Unresolved product/design decisions requiring user approval.

---

## 2. How to Read & Execute Subtasks

1. **Check `05_OPEN_QUESTIONS_AND_DECISIONS.md` first**: Before starting a subtask, verify whether any blocking question (`Blocked: Yes`) affects it.
2. **Follow dependency order**: Execute `TASK-01`, `TASK-03`, `TASK-04`, `TASK-08`, `TASK-09` (no upstream blockers) before `TASK-02`, `TASK-05`, `TASK-06`, `TASK-07`.
3. **Read target files before editing**: Inspect the exact local files listed in the subtask (`src/lib/stats.ts`, `src/components/charts/equity-curve.tsx`, `src/app/(workspace)/progress/page.tsx`, etc.) so you reuse existing helpers and types.
4. **Execute one subtask at a time**: Keep diffs focused on the subtask's exact file paths. Do not refactor unrelated modules.

### Mandatory Stop Rule
> **Never guess missing implementation requirements. If a task depends on unclear behaviour, missing data, or an unapproved design decision, stop that subtask and request clarification.**

---

## 3. Preserving `edgebook` Architecture, Design & Apple-Grade Minimalism

- **Theme, Fonts & Layout**: Always use `edgebook` CSS variables from `src/app/globals.css` (`--canvas`, `--surface`, `--raised`, `--line`, `--ink`, `--muted`, `--profit`, `--loss`, `--gold`) and `Inter Variable`, `JetBrains Mono Variable` (`.num` tabular-nums), `Instrument Serif`. Preserve the existing `Sidebar` / `TabletRail` / `BottomTabs` layout. Never import `inklyn.app`'s `#050505` background or `Geist` font.
- **Ask Before Changing Navigation or Placement**: Do **not** silently add items to `NAV_ITEMS` (`src/components/shell/nav.tsx`) or invent new top-level routes. Whenever a new feature could live in multiple places or needs a sidebar item, **stop and ask the user** with 2 concise options.
- **Containers & Borders**: Use `.panel` (`1px solid var(--line)`, `14px` radius, subtle `--edge-top` inset sheen) in workspace pages and `.lb-card` (`20px` radius) in `/lab`.
- **Minimal Text (Premium Apple-Grade Restraint)**: Use as little text as possible—short 1–3 word labels, crisp `.num` figures, and zero verbose paragraphs or filler copy.
- **Animations & Micro-Interactions**: Use `motion/react` (`^12.15.0`) with `var(--ease-ios)` (`cubic-bezier(0.32, 0.72, 0, 1)`), subtle delayed/staggered card reveals (`staggerChildren: 0.04–0.06`), gentle `whileTap` feedback, smooth `layoutId` tab pills, and `@media (prefers-reduced-motion: reduce)` support. Do not import `gsap` or `lenis`.
- **Persistence**: Never introduce Supabase or a new backend database. All user data flows through `useApp` (`src/lib/store.ts`) → `services/storage.ts` (IndexedDB + Google Drive sync queue).

---

## 4. Validation & Progress Reporting

After completing **each** subtask:
1. Run typecheck: `npm run typecheck`
2. Run unit tests: `npm test`
3. Run linter: `npm run lint`
4. Verify rendered UI in the browser (desktop `1440×900` and mobile `<768px`, in both Light and Dark themes) if the subtask touches UI components.
5. Report:
   - Subtask ID & modified/created file paths.
   - Exact command outputs (`typecheck`, `test`, `lint`).
   - Any newly discovered edge cases or questions before moving to the next subtask.
