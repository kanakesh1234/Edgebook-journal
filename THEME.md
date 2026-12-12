# Edgebook Theme Specification (`THEME.md`)

Extracted directly from `src/app/globals.css`, `src/components/journal/flow-ui.tsx`, and the production baseline (`ce2537c`) pages (Dashboard, Journal, Analytics, and restored Log trade & Review).

---

## 1. Colour Palette (Single Source of Truth)

Edgebook uses **warm paper neutrals** in Light mode and **obsidian charcoal neutrals** in Dark mode, paired with **restrained champagne gold** as the single brand accent and **muted emerald / coral** for trading profit & loss. No navy tints and no rainbow iOS system hues (`#0A84FF`, `#BF5AF2`, `#FF9F0A`, `#FF375F`, `#5E5CE6`, `#30D158`, `#FF453A`).

### Surfaces & Lines

| Token | Tailwind Utility | Light Mode | Dark Mode | Role |
|---|---|---|---|---|
| `--canvas` | `bg-canvas` | `#f7f4ee` | `#0b0b0e` | Page background |
| `--surface` | `bg-surface` | `#fcfaf5` | `#131317` | Primary cards, panels, modal surface |
| `--raised` | `bg-raised` | `#fffefb` | `#1b1b21` | Inputs, chips, nested interactive cards |
| `--overlay` | `bg-overlay` | `#fffefa` | `#222229` | Modals, sheets, popovers, toasts |
| `--well` | `bg-well` | `rgb(38 34 26 / 0.035)` | `rgb(255 255 255 / 0.04)` | Recessed wells / tracks |
| `--well-hover` | `bg-well-hover` | `rgb(38 34 26 / 0.06)` | `rgb(255 255 255 / 0.075)` | Hovered recessed wells |
| `--edge-top` | — | `rgb(255 255 255 / 0.65)` | `rgb(255 255 255 / 0.08)` | 1px top inset highlight on dark panels |
| `--line` | `border-line` | `#e7e1d4` | `#26262f` | Standard card & input border |
| `--line-soft` | `border-line-soft` | `#efeadf` | `#1d1d24` | Subtle internal dividers |
| `--line-strong` | `border-line-strong` | `#d6cebd` | `#3a3a47` | Hover borders, inactive checkboxes |
| `--scrim` | — | `rgb(38 34 26 / 0.32)` | `rgb(0 0 0 / 0.68)` | Modal backdrop |

### Text & Ink Hierarchy

| Token | Tailwind Utility | Light Mode | Dark Mode | Role |
|---|---|---|---|---|
| `--ink` | `text-ink` | `#26221a` | `#f4f1ea` | Primary headings, body, active values |
| `--muted` | `text-muted` | `#6e6657` | `#a8a399` | Secondary labels, descriptions, inactive tabs |
| `--faint` | `text-faint` | `#9a9182` | `#78736a` | Placeholders, hints, metadata, eyebrows |

### Brand Accent (Restrained Gold)

| Token | Tailwind Utility | Light Mode | Dark Mode | Role |
|---|---|---|---|---|
| `--gold` | `text-gold` / `border-gold` | `#8c6d2e` | `#d8b36a` | Accent text, active step dot, eyebrows, focus rings |
| `--gold-deep` | `text-gold-deep` | `#77591f` | `#b28d45` | Primary button gradient bottom, active light-mode nav |
| `--gold-strong` | `bg-gold-strong` | `#b78e3e` | `#cfa556` | Solid gold button fills, active segmented thumbs |
| `--gold-strong-hover` | `bg-gold-strong-hover` | `#a88136` | `#dfba70` | Hovered gold button fill |
| `--on-gold` | `text-on-gold` | `#231a09` | `#18130a` | High-contrast ink on solid gold fills |

### Semantic Trading States

| Token | Tailwind Utility | Light Mode | Dark Mode | Role |
|---|---|---|---|---|
| `--profit` | `text-profit` / `bg-profit` | `#40795b` | `#49b675` | Profit P&L, Long, checked rules, completed steps |
| `--profit-deep` | `text-profit-deep` | `#2f5f46` | `#2c7a4d` | Deep profit emphasis |
| `--loss` | `text-loss` / `bg-loss` | `#ac5157` | `#e06c75` | Loss P&L, Short, stop-loss, validation warnings |
| `--loss-deep` | `text-loss-deep` | `#8f4149` | `#b2434c` | Deep loss emphasis |
| `--info` | `text-info` | `#4c6e9e` | `#6ea8fe` | Subtle informational accent (sparingly) |

---

## 2. Typography

| Role | Font Family / Utility | Size / Weight / Tracking |
|---|---|---|
| Sans (Primary UI) | `"Inter Variable", -apple-system, "SF Pro Text", "SF Pro Display", Inter, system-ui, sans-serif` | Default body, buttons, labels, KPIs |
| Mono (Tabular / Technical) | `"JetBrains Mono Variable", ui-monospace, SFMono-Regular, monospace` | Tickers, chart axes, small aligned grids |
| Serif (Editorial) | `"Instrument Serif", Georgia, serif` | Marketing / editorial display accents |
| Step Title (`StepTitle`) | `text-[28px] sm:text-[32px] lg:text-[36px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink` | Step headings in Plan & Record |
| Step Subtitle | `mt-2 text-[15px] leading-snug text-muted` | Supporting description below title |
| Eyebrow / Rail Header | `text-[11px] font-semibold uppercase tracking-[0.14em] text-gold` | Rail header & Review trade meta |
| Field Label (`Label`) | `text-[13px] font-medium text-muted` | Form field labels (with optional green check dot) |
| KPI Numerals (`.kpi`) | `font-sans font-weight: 560; letter-spacing: -0.015em; line-height: 1.05` | Large hero financial figures |
| Dense Figures (`.num` / `.tabular`) | `font-variant-numeric: tabular-nums` | Prices, times, P&L, counts |

---

## 3. Radii & Depth

| Token / Class | Value | Usage |
|---|---|---|
| `--radius-panel` | `14px` (`.apple .panel`: `24px` / `28px` squircle) | Main dashboard & journal panels |
| `--radius-control` | `10px` | Sidebar nav items, skeletons |
| Modal / Choice Card | `rounded-[22px]` | `TicketCard`, `ChoiceCard`, modal containers |
| Inputs / Check Rows | `rounded-2xl` (`16px`) | `TextBox`, `TextBlock`, `CheckRow`, `BinaryChoice`, `Stepper` |
| Buttons / Chips / Segmented | `rounded-full` (`9999px`) | `PrimaryButton`, `QuietButton`, `Chip`, `Segmented`, `GlassIconButton` |
| Icon Squircle (`IconTile`) | `rounded-[9px]` (`30px × 30px`) | Small semantic icon tiles |

### Shadows

- `--shadow-rest` (`shadow-panel`):
  - Light: `0 1px 2px rgb(48 40 24 / 0.05), 0 1px 3px rgb(48 40 24 / 0.04)`
  - Dark: `0 1px 2px rgb(0 0 0 / 0.55), 0 0 0 1px rgb(255 255 255 / 0.02)`
- `--shadow-lift` (`shadow-lift`):
  - Light: `0 12px 32px -14px rgb(48 40 24 / 0.18)`
  - Dark: `0 18px 42px -18px rgb(0 0 0 / 0.72), 0 0 0 1px rgb(255 255 255 / 0.05)`
- `--shadow-overlay` (`shadow-overlay`):
  - Light: `0 24px 64px -24px rgb(48 40 24 / 0.28)`
  - Dark: `0 30px 80px -20px rgb(0 0 0 / 0.85), 0 0 0 1px rgb(255 255 255 / 0.07)`

---

## 4. Standard Component Recipes (`flow-ui.tsx` & `globals.css`)

- **Primary Button (`PrimaryButton`):**
  - Enabled: `h-11 rounded-full px-6 text-[15px] font-semibold bg-gradient-to-b from-gold-strong to-gold-deep text-on-gold shadow-[0_6px_14px_-6px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.28)] hover:brightness-110 active:scale-[0.97]`
  - Disabled: `cursor-not-allowed bg-ink/[0.07] text-faint`
- **Quiet / Secondary Button (`QuietButton`):**
  - `rounded-full px-3 py-2 text-[14px] font-medium text-muted hover:text-ink disabled:opacity-40`
- **Text Input (`TextBox` / `TextBlock`):**
  - `rounded-2xl border border-line bg-raised px-4 py-3 text-[16px] text-ink placeholder:text-faint hover:border-line-strong focus:border-gold/60 focus:ring-4 focus:ring-gold/10`
- **Chip (`Chip`):**
  - Unselected: `min-h-11 lg:min-h-10 rounded-full border border-line bg-raised px-4 py-2 text-[15px] font-medium text-muted hover:border-line-strong hover:text-ink`
  - Selected: `border-gold/55 bg-gold/10 text-gold` (or `profit` / `loss` variants)
- **Segmented Control (`Segmented`):**
  - Track: `rounded-full p-1` + `glass.control` (`border border-white/60 dark:border-white/10 bg-surface/55 backdrop-blur-xl`)
  - Active thumb: `rounded-full bg-surface shadow-[0_1px_3px_rgb(0_0_0/0.12)]`
- **Sticky Glass Bars (`SheetFrame` header/footer):**
  - `bg-surface/70 backdrop-blur-xl backdrop-saturate-150`, footer bordered with `border-t border-line/60`
- **Progress Rail (`StepRail`):**
  - `w-[15.5rem] border-r border-line/60 bg-ink/[0.025]`; done = `border-profit bg-profit text-canvas`; current = `border-gold bg-gold/10 ring-4 ring-gold/15` with `bg-gold-strong` dot; todo = `border-line-strong bg-transparent`.
