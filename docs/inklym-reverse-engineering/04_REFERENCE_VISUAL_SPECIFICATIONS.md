# 04 — Reference Visual Specifications (`https://inklyn.app`)

> **Measurement Discipline**: All values under **Observed Measurements** were read directly via Playwright `getBoundingClientRect()`, `getComputedStyle()`, and SVG `viewBox` attributes at `1440×900` (and `1200×609` for initial `/dashboard`). Any inferred or unmeasured values are explicitly marked under **Estimates / Unobserved**.

---

## 1. Screenshots Inventory

All supporting screenshots are saved in `docs/inklym-reverse-engineering/screenshots/`:
- `01-landing-viewport.png` — Public landing hero (`/`)
- `02-analytics-equity-radar.png` — Landing `Equity · after fees` + `When you trade best` radar (`/`)
- `03-day-in-ink-mnq-chart.png` — Landing `From the plan to the review` + `MNQ · 1m` chart (`/`)
- `04-prop-accounts-payouts.png` — Landing prop account cards + `Payouts vs Spent on evals` (`/`)
- `05-monte-carlo-rules.png` — Landing `Know where every account stands` + Monte Carlo (`/`)
- `06-feature-journal-analytics.png` — `/features/journal-analytics`
- `07-tool-will-you-pass.png` — `/tools/will-you-pass` (`tlFan` Monte Carlo calculator)
- `08-auth-dashboard.png` — Authenticated `/dashboard` (`1200×609` initial viewport)
- `09-auth-stats.png` — Authenticated `/stats` (`Overview`, `1440×900`)
- `10-auth-trades.png` — Authenticated `/trades` (`1440×900`)
- `11-auth-accounts.png` — Authenticated `/accounts` (`1440×900`)
- `12-auth-stats-behaviour.png` — `/stats/behaviour` (`1440×900`)
- `13-auth-stats-what-if.png` — `/stats/what-if` (`1440×900`)
- `14-auth-stats-discipline.png` — `/stats/discipline` (`1440×900`)
- `15-auth-stats-prop.png` — `/stats/prop` (`1440×900`)
- `16-auth-strategies.png` — `/strategies` (`1440×900`)
- `17-auth-stats-tags.png` — `/stats/tags` (`1440×900`)
- `18-auth-stats-full.png` — `/stats` full-page scroll capture (`1440×900`)
- `19-auth-journal-new.png` — `/journal/new` account-required gate
- `20-auth-days.png` — `/days` (`Plan, trade, review — one page per day`)
- `21-auth-inkpad.png` — `/pad` (`inkPad`)
- `22-auth-news.png` — `/news` (macro news calendar)
- `23-auth-accounts-new.png` through `29-after-account-create.png` — 4-step `/accounts/new` wizard (`Firm` → `Plan & size` → `Rules` → `Details` → created)
- `30-journal-new-form.png` — `/journal/new` full trade-logging form + live impact preview
- `31-import-with-account.png` — `/import` CSV/MT5 import flow
- `32-dashboard-populated.png` — Populated `/dashboard` (`hv-curve` `1368×190`, `v3-radar` `506×440`, `Trading calendar`)
- `33-trades-populated.png` — Populated `/trades` (`1 trade · 0 reviewed`, `Needs review` pill)
- `34-accounts-populated.png` — Populated `/accounts` (`Topstep 50K eval #1` card + `Account command view`)

---

## 2. Page Layout & Container Dimensions (Observed)

### Global Theme & Typography (`https://inklyn.app`)
- **Body Background**: `rgb(5, 5, 5)` (`#050505`)
- **Body Text**: `rgb(237, 237, 237)` (`#ededed`)
- **Primary Font**: `Geist, "Geist Fallback"`
- **Landing Hero `<h1>`**: `66px`, weight `500`, line-height `67.32px` (`1.02`), letter-spacing `-2.97px` (`-0.045em`), color `rgb(244, 244, 244)`, width `472px`.
- **Landing Section `<h2>`**: `48px`, weight `500`, line-height `49.44px` (`1.03`), letter-spacing `-2.16px` (`-0.045em`), color `rgb(244, 244, 244)`.
- **Body Copy `<p>`**: `16px`, weight `400`, line-height `24px` (`1.5`), color `rgb(168, 168, 172)`.
- **Top Navigation (`nav[aria-label="Main"]`)**: `1440×64px`, horizontal padding `0px 44px`, transparent background.

### Authenticated `/stats` 12-Column Grid Geometry (`1440×900` viewport)
Observed container widths inside `<main>` (total content span `1368px`, `12`-column grid with `~10px`–`12px` gutter):
- **Notice / Insight Banner (`.sv3-nt`)**: `1368×95px`, `border-radius: 18px`, `background: rgb(13, 13, 13)`, `border: 0px`.
- **Main Chart Panel (`.sv3-pn.sv3-s8.sv3-main`)**: `909×472px` (8 cols), `border-radius: 18px`, `background: rgb(20, 20, 20)`, `box-shadow: rgba(255, 255, 255, 0.05) 0px 1px 0px 0px inset, rgba(0, 0, 0, 0.9) 0px 24px 50px -30px`.
- **Side Panel (`.sv3-pn.sv3-s4`)**: `449×472px` (4 cols), `border-radius: 18px`, `background: rgb(13, 13, 13)`.
- **7-Col / 5-Col Row (`.sv3-s7` / `.sv3-s5`)**: `794×404px` and `564×404px`, `border-radius: 18px`, `background: rgb(13, 13, 13)`.
- **Lower 4-Col / 8-Col Row**: `449×359px` and `909×359px`, `border-radius: 18px`, `background: rgb(13, 13, 13)`.
- **Embedded `.sv2-card`**: `564×359px`, `padding: 14px`, `border-radius: 0px`.

### Landing Page Card Geometry (`1440×900`)
- **Equity Card Container**: `795×400px`, `border-radius: 22px`, `padding: 22px`, `box-shadow: rgba(255, 255, 255, 0.07) 0px 0px 0px 1px inset, rgba(255, 255, 255, 0.07) 0px 1px 0px 0px inset` (simulated hairline border via inset shadow).
- **Silk Shader Backdrop Containers**: `26px` (`dsp`, `msp`, `full2`) and `28px` (`dss`, `pss`, `band`) corner radii.

---

## 3. Graph & Chart Dimensions (Observed)

| Chart / Visualization | Page | Rendering | Rendered Size (`px`) | SVG `viewBox` | Key Visual Details |
|---|---|---|---|---|---|
| Hero Mini Curve (`.crv`) | `/` | SVG | `320×90` | `0 0 280 92` | 2 `<path>` elements (stroke + area gradient) |
| `MNQ · 1m` Trade Replay | `/` | SVG | `632×168` | `0 0 640 180` | 7 gridlines + `<g>` candle/level layers |
| `Equity · after fees` (`.eqsvg`) | `/` | SVG | `795×200` | `0 0 760 200` | 4 horizontal `<line>` gridlines, 2 `<path>`s |
| `When you trade best` (`.rad`) | `/` | SVG | `275×251` | `0 0 300 300` | 6 `<polygon>` rings + radial `<line>` axes |
| `Rules kept` Gauge | `/` | SVG | `160×148` | `0 0 140 140` | Circular tick `<line>` ring |
| Strategy Sparklines (×4) | `/` | SVG | `158–163 × 51–54` | `0 0 200 56` | 2 `<path>`s (line + area) |
| Prop Account Sparklines (×3, `.psp`) | `/` | SVG | `150×44` | `0 -2 120 34` | Single `<polyline>` |
| `Payouts vs Spent` (`.fsv`) | `/` | SVG | `476×145` | `0 0 560 170` | 3 gridlines, 3 `<path>`s, `<g>` & `<text>` labels |
| Monte Carlo Replays (`.mcs`) | `/` | SVG | `347×150` | `0 0 300 150` | 2 reference `<line>`s + `<g>` of 60 replay paths |
| Pass Odds Fan (`.tlFan`) | `/tools/will-you-pass` | SVG | `664×292` | `0 0 760 320` | 28 sample paths + target & trailing floor lines |
| Stats Overview Curve (`.sv3-ldr`) | `/stats` | SVG | `909×420` | *(none; fluid)* | Main 8-col card equity/drawdown ladder |
| Behaviour Charts (×4) | `/stats/behaviour` | `<canvas>` | `679×340`, `564×340`, `679×260` | N/A | Inside `.sv3-pc` (`0px` radius, transparent bg) |
| Behaviour Drawdown Shapes (`.ddsh` ×3) | `/stats/behaviour` | SVG | `81×120` | `0 0 100 120` | Mini drawdown shape thumbnails |
| Hold-Time Curve | `/stats/behaviour` | SVG | `766×240` | `0 0 766 240` | `block overflow-visible` |
| What-If Replay (`.hc2`) | `/stats/what-if` | SVG | `970×499`, `309×142` | `0 0 700 360`, `0 0 300 138` | Baseline vs counterfactual overlay |
| Tag Sparklines (×4) | `/stats/tags` | SVG | `120×48` | `0 0 120 48` | Inline tag performance sparklines |

---

## 4. Widget Placement, Responsive Behaviour & Animations

### Observed Behaviour
- **Bottom Floating Dock (Authenticated)**: Fixed bottom dock with `ink` logo, `Dashboard`, `Journal`, `Stats`, `Accounts`, `Apps` popover (`inkX`, `inkLink`, `inkPad`, `News`, `Personal`), account status pill (`No accounts — Create one`), trial badge, `Hide balances` eye button, `Appearance (A)` shortcut, and `+` (`Log trade`) action.
- **Zero-Data Fallback Pattern**: When an authenticated user has `< 50` trades, `/stats/*` still renders the full interactive layout using Ink's 138-trade sample dataset behind a clear top banner (`Example · 0 of 50 logged · 50 to go`) with direct `Import trades` and `Log a trade` CTAs.
- **Inline Insight Banner (`What Ink noticed`)**: Top full-width banner (`1368×95px`) on every `/stats/*` tab summarizing 1–4 computed behavioural findings with `↗` drill-down links.

### Estimates / Unobserved
- **Responsive Breakpoints**: Authenticated pages were captured at `1440×900` and `1200×609`. Exact tablet (`768px`) and mobile (`375px`) breakpoint collapse rules for `.sv3-pn` grid columns (`sv3-s8`, `sv3-s4`, `sv3-s7`, `sv3-s5`) were not measured directly; however, `edgebook` already has responsive breakpoints (`≥1280px` `Sidebar`, `768–1279px` `TabletRail`, `<768px` `MobileTopBar` + `BottomTabs`) which must be preserved.
- **Exact Animation Easings on `inklyn.app`**: Landing page uses WebGL `<canvas>` silk shaders (`hsilk`, `dsp`, `dss`, `pss`, `msp`, `band`, `tsk`, `full2`) and scroll-linked transforms; exact CSS cubic-bezier curves in minified bundles were not extracted. In `edgebook`, use `edgebook`'s existing `--ease-ios` (`cubic-bezier(0.32, 0.72, 0, 1)`) and `motion/react`.
