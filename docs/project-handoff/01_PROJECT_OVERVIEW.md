# EdgeBook Project Overview

**Workspace Path:** `/Users/nandigamkanakeswararao/pictures/ox-test`  
**Current Phase:** Step 1 Implemented (Automated checks passed; manual browser verification pending)  
**Initiative:** Multi-step adaptation of best-in-class journaling, prop-firm telemetry, and workflow smoothness inspired by `https://inklyn.app` ("Ink"), tailored strictly to EdgeBook's own visual identity and existing workspace features.

---

## 1. Project Vision

EdgeBook is a comprehensive trading journal, prop-firm risk and fee tracker, AI coaching environment, and market-replay backtesting workspace. The ongoing multi-step initiative upgrades EdgeBook from a feature-rich but fragmented journal into a calm, spatially structured trading command centre—matching Inklyn's level of responsiveness, rounded geometry, subtle frosted surfaces, keyboard flow, and verified prop-firm rule automation without sacrificing EdgeBook's visual DNA or existing subsystems.

---

## 2. Technology Stack (Verified in `package.json` & Runtime)

| Layer | Technology / Package | Notes |
| --- | --- | --- |
| Framework | Next.js (`^15.3.3` in `package.json`, `15.5.27` during build) | App Router workspace under `src/app/(workspace)/` |
| UI Runtime | React (`^19.1.0`) | Client + RSC architecture |
| Styling | Tailwind CSS v4 + custom CSS tokens (`globals.css`, `lab.css`) | Zero theme drift permitted |
| State & Sync | Zustand (`zustand ^5.0.5`) | `useApp` in `src/lib/store.ts` with local storage mirror & Google Drive merge (`src/lib/services/storage.ts`) |
| Motion | `motion ^12.15.0` | Scroll-driven `useScroll` + `useTransform` spatial transitions |
| Rich Text | Tiptap (`@tiptap/* ^3.31.4`) | Used in Lessons and rich journaling writers |
| Charting | `lightweight-charts ^5.2.1` + `recharts ^2.15.3` + custom SVG | Backtesting charts, equity curve, fee break-even crossover chart |
| Browser Tooling | `puppeteer-core ^25.8.0` | Local headless automation dependency |
| Test Runner | Node.js `--experimental-strip-types` + `./tests/_alias-loader.mjs` | Unified suite entry at `tests/run-all.ts` |

---

## 3. EdgeBook Design Identity & Tokens

EdgeBook's identity is built around two signature themes and three local `@fontsource` typefaces configured in `src/app/layout.tsx` and `src/app/globals.css`. Preserving these exact themes, fonts, and palette tokens is a hard constraint across all adaptation steps.

### Typography
- **Sans / UI:** `@fontsource-variable/inter/opsz.css` (Inter Variable)
- **Editorial / Serif Display:** `@fontsource/instrument-serif` (Instrument Serif)
- **Numeric / Telemetry / Mono:** `@fontsource-variable/jetbrains-mono` (JetBrains Mono Variable)

### Theme Palettes
| Token | Warm Paper (Light) | Obsidian (Dark) | Role |
| --- | --- | --- | --- |
| `--canvas` | `#f7f4ee` | `#0b0b0e` | Primary background canvas |
| `--surface` | `#fcfaf5` | `#131317` | Card / primary panel surface |
| `--raised` | `#fffefb` | `#1b1b21` | Elevated popover / card surface |
| `--overlay` | `#fffefa` | `#222229` | Modal / floating sheet surface |
| `--ink` | `#26221a` | `#f4f1ea` | Primary foreground text |
| `--profit` | `#40795b` | `#49b675` | Positive P&L / healthy cushion |
| `--loss` | `#ac5157` | `#e06c75` | Loss / risk / breach states |
| `--gold` | `#8c6d2e` | `#d8b36a` | Brand accent / highlight |
| `--gold-strong` | `#b78e3e` | `#cfa556` | Strong interactive accent |

---

## 4. Existing Application Architecture & Subsystems

The workspace shell (`src/app/(workspace)/layout.tsx` and `src/components/shell/nav.tsx`) organizes EdgeBook into dedicated top-level destinations across desktop (`Sidebar`), tablet (`TabletRail`), and mobile (`MobileTopBar`, `BottomTabs`, `MenuSheet`):

- **Home (`/dashboard`):** Performance telemetry, Today panel, calendar preview, equity curve, and account/global overview.
- **Feed (`/feed`):** Community/activity feed stream.
- **Lessons (`/lessons`, fullscreen `/lessons/new`):** Tiptap-backed trading lessons and educational notes.
- **Journal (`/journal`):** Trade log, `JournalEntry` execution lifecycle (`stopAdjustments`, `maxProfit`, `maxLoss`, `partialExits`, `linkedHedges`, `preTradeChecklist`, `review`, `lessonIds`, `planId`), account scoping, CSV import, and "Move to account" assignment for legacy untagged entries.
- **Practise (`/practice`):** Interactive execution training (`coach`, `consistency`, `game`, `ict-lab`, `pacing`, `xp`, `focus`) and **Matrix** progression (`weekend-boss`, `game-modes`).
- **Trading Lab (`/lab`):** Redesigned in Step 1 into a Spatial Command Centre (`Overview` landing hero scrolling smoothly into Spatial Hub portals for `Accounts`, `Fee Tracker`, and `Playbook` / setups, plus a floating glass capsule switcher).
- **Backtesting (`/backtesting`, `/backtesting/create`, fullscreen `/backtesting/session`):** Independent market-replay backtesting engine with multi-chart views, indicators, order engine, and journal replay integration.
- **Friends (`/friends`):** Peer social state and comment interactions.
- **Settings (`/settings`):** Workspace preferences, `Starting Equity` baseline for global aggregate metrics, export/sync controls, and storage diagnostics.
- **Minato AI (`src/components/ai/minato.tsx`, `src/lib/minato/*`):** Built-in AI assistant and Mind Engine (`docs/MIND-ENGINE.md`), brain state, resilience, and contextual actions across journal & lab state.

---

## 5. Sync & Persistence Model

- Primary state lives in Zustand (`useApp` in `src/lib/store.ts`) backed by local mirror storage and Google Drive JSON sync (`src/lib/services/storage.ts`).
- Offline/reconnection resilience uses `persistNow`, tombstones, and a retry queue.
- Deterministic conflict resolution via `mergeJournalPayloads` merges trades, `challenges` (keyed by `updatedAt ?? createdAt`), `feeLedger` entries, and `dismissedRenewals` without silently dropping user history.
