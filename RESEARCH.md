# Design Research: Apple HIG & Premium Finance/Productivity Craft (`RESEARCH.md`)

Prepared for the Edgebook **Log Trade**, **Review**, and **Trade Autopsy** redesign, strictly grounded in Edgebook's obsidian-and-champagne-gold identity (`THEME.md`) and zero-feature-loss baseline (`FEATURES.md`).

---

## Sources & Reference Domains

1. **Apple Human Interface Guidelines (HIG)** — Dark Mode, Materials & Liquid Glass, Typography, Layout & Spacing, Pickers & Date/Time Entry, Segmented Controls, Text Fields, Popovers & Sheets, Buttons, Motion & Feedback, and Accessibility (contrast ≥ 4.5:1, focus visibility, reduced motion).
2. **Premium Finance & Productivity Benchmarks** — Principles distilled from **Apple Stocks / Wallet** (high-contrast tabular numerals, restrained semantic profit/loss color, calm dark surfaces), **Linear** (keyboard-first speed, 4pt spacing grid, crisp 1px borders, subtle surface elevation, zero visual noise, ≤200ms feedback), **Stripe Dashboard** (hierarchy through typography and whitespace rather than rainbow decoration, anxiety-reducing clarity in empty/live states), **Things 3** (progressive disclosure, gentle tactile spring motion, clean inset grouping), and **Robinhood** (immediate live P&L/result feedback as numbers change, effortless numeric entry).

*We adopt interaction and hierarchy principles only — never copying external visuals, icons, or foreign system colors.*

---

## 14 Concrete Principles Mapped to Edgebook

### 1. Monochromatic Accent Discipline & Semantic Color Restraint (Apple HIG Dark Mode + Stripe)
- **Principle:** In dark mode, limit the interface to layered obsidian neutrals and a single brand accent; reserve green and red strictly for domain-meaningful profit/loss or long/short states. Never mix foreign system hues (iOS blue `#0A84FF`, purple `#5E5CE6`, pink `#FF375F`, or gray-lavender fills) or neon glows.
- **Mapping:**
  - **Log Trade:** Replace the gray-lavender Exit tile (`#8f99a8`/`#667085`), gold glow rings, and green-vs-gold step mismatch with pure `THEME.md` tokens (`--gold`, `--surface`, `--raised`, `--line`). Use gold for active step, primary CTA, focus ring, and active selections; green/red strictly for P&L sign, Long/Short, TP/SL semantics.
  - **Review:** Replace `#5e5ce6` purple audit/category tiles and links in `autopsy.tsx` with Edgebook gold (`bg-gold/12`, `text-gold`, `border-gold/30`).
  - **Trade Autopsy:** Replace `#ff375f` pink video indicator dots in `entry-detail-modal.tsx` with `--loss` or `--gold-strong` tokens; keep all chrome in obsidian/gold.

### 2. Surface Elevation Over Heavy Shadows & No Boxes-Inside-Boxes (Apple HIG Materials + Linear)
- **Principle:** Convey depth in dark mode through subtle luminance steps (`--canvas` → `--surface` → `--raised` → `--overlay`), 1px hairline borders (`--line`), and a delicate 1px top inset highlight (`--edge-top`), avoiding nested card-inside-card clutter.
- **Mapping:**
  - **Log Trade:** Flatten Entry/Exit/SL/TP into a cohesive, single-level execution grid rather than heavy nested cards with thick inner boxes; use clean hairline dividers and subtle surface lifts.
  - **Review:** Present the compact trade-facts header as a quiet single-surface strip rather than competing boxed widgets.
  - **Trade Autopsy:** Use clean iOS-style inset grouped rows (`bg-raised` with 1px `border-line`) and generous whitespace between narrative sections.

### 3. Hero-First Visual Hierarchy & Live Result Feedback (Apple Stocks + Robinhood)
- **Principle:** Place the single most consequential number at the top in a commanding display weight, and update it live as inputs change so the user feels immediate cause-and-effect without mental math.
- **Mapping:**
  - **Log Trade:** Elevate Net P&L into a live result hero that recalculates automatically from Direction + Entry + Exit + Quantity (using instrument point value, e.g. MNQ = $2/pt) while allowing direct manual override at any time; display live points, R-multiple, and hold time directly in the hero's quiet metadata strip.
  - **Trade Autopsy:** Keep the P&L hero + R-multiple + verdict as the immediate visual anchor, followed by a crisp price/timing summary and a scannable trade story.

### 4. Typography Scale, Tabular Numerals & Zero Micro-Noise (Apple HIG Typography + Apple Wallet)
- **Principle:** Limit to 1–2 font families (`Inter` for UI + `JetBrains Mono` / `tabular-nums` for figures), avoid ultralight weights, enforce `font-variant-numeric: tabular-nums` on every price, P&L, R, and timestamp so digits never jitter during live typing, and eliminate redundant helper text ("Optional", "price & NY time · optional").
- **Mapping:**
  - **Log Trade:** Strip all "Optional" labels, "Negative for a loss" filler, and redundant subtitles. Apply `tabular-nums` uniformly across P&L, Entry, Exit, SL, TP, Quantity, Time, and R.
  - **Review & Autopsy:** Keep headers crisp (`StepTitle`), metadata quiet (`--muted` / `--faint`), and prose comfortable (`15px`, `leading-[1.55]`).

### 5. 4pt Spacing Grid & Concentric Corner Radii (Apple HIG Layout + Linear)
- **Principle:** Align every gap, padding, and control height to a strict 4pt grid (4, 8, 12, 16, 20, 24, 32px). Nested elements must obey concentric radii (`R_inner = R_outer - padding`) so corners feel optically precision-milled.
- **Mapping:**
  - **Log Trade / Review / Autopsy:** Standardize container radius (`20px`–`24px`), inner input/control radius (`12px`–`14px`), and pill controls (`rounded-full`) with consistent `p-4` / `gap-3` / `space-y-5` rhythm across the wide desktop modal.

### 6. Mental-Flow Grouping & Wide-Modal Utilization (Stripe + Linear)
- **Principle:** Organize inputs in the exact chronological sequence a user thinks about the event—not the database schema—and use available horizontal space purposefully so core fields stay visible without excessive scrolling.
- **Mapping:**
  - **Log Trade:** Structure top-to-bottom by the trader's mental flow:
    1. **Result Hero** (live P&L + auto pts / R / hold duration)
    2. **Direction & Instrument** (Long / Short segmented control + quick instrument pill)
    3. **Entry & Exit** (2-column side-by-side price + custom NY time picker)
    4. **Size & Risk** (Quantity stepper + Stop Loss & Take Profit side-by-side + live R:R strip)
    5. **Progressive Disclosure** (rare/advanced fields: Stop Trail, Peak Profit/MFE/MAE, Trade Day, Manual R override — collapsed inline when empty, auto-expanded when populated by sync or user).

### 7. Contextual Popover Pickers That Never Obscure Sibling Fields (Apple HIG Pickers & Popovers)
- **Principle:** Replace native browser `<input type="time">` controls (which render foreign OS chrome and light-blue highlights) with a compact, anchored popover picker featuring predictable wheel columns (Hour, Minute, AM/PM) with CSS scroll-snap, a centered selection band, direct keyboard entry, and instant dismissal on Escape or outside click. Never cover sibling inputs or lose edits on outside dismiss.
- **Mapping:**
  - **Log Trade (`NyTimePicker`):** Build a dedicated Apple-style `NyTimePicker` component exclusively for Log Trade: compact tappable pill (`9:57 AM` with subtle `NY` indicator), anchored popover with 3 scroll-snap wheel columns (`1–12`, `00–59`, `AM/PM`), centered gold-tinted selection band, direct shorthand typing (`0957`, `957a`, `1430`), Up/Down arrow stepping, `Now` quick button, clear button, Esc/outside-click dismissal, and chronological validation between Entry and Exit times.

### 8. Keyboard-First Speed & Instrument-Aware Numeric Stepping (Linear + Apple HIG Text Fields)
- **Principle:** Power users logging trades after a fast session should never have to reach for the mouse. Auto-focus the first primary input, support logical `Tab`/`Shift+Tab` and `Enter` progression, preserve caret position during formatting, and let `ArrowUp`/`ArrowDown` step prices by the instrument's real tick size (e.g., `0.25` for MNQ/NQ/ES/MES).
- **Mapping:**
  - **Log Trade:** Auto-focus Direction/Entry (or P&L) cleanly on step entry; bind `ArrowUp`/`ArrowDown` on price inputs to step by instrument tick (`0.25` for MNQ/NQ/ES/MES, `0.1` for GC/MGC, `0.01` default; `Shift+Arrow` for 4 ticks = 1 point); preserve `⌘↵` / `Ctrl↵` to save.

### 9. Inviting, Legible Empty States (Stripe + Apple HIG Dark Mode)
- **Principle:** Empty fields must look ready for input, not disabled or broken. Avoid washed-out placeholders that fail contrast or grayed-out surfaces that resemble read-only state.
- **Mapping:**
  - **Log Trade:** Style empty Entry, Exit, SL, TP, and Time fields with crisp `--raised` surfaces, legible `--faint`/`--muted` placeholders (`0.00`, `Set time`), and clear hover/focus elevation (`border-line-strong` → `border-gold/60`).

### 10. Unified Control Vocabulary (Apple HIG Segmented Controls & Buttons)
- **Principle:** Use one consistent visual language for segmented controls, binary choices, chips, text fields, and primary/quiet buttons. Active thumbs and primary actions must share the exact same gold accent family.
- **Mapping:**
  - **Log Trade & Review:** Align `Segmented`, `BinaryChoice`, `Chip`, numeric inputs, and `PrimaryButton` height (`40px`–`44px`), radius, border weight, and gold active state. Eliminate ad-hoc one-off button styles.

### 11. Purposeful, Brief Spring Motion with Reduced-Motion Parity (Apple HIG Motion + Things 3)
- **Principle:** Keep UI transitions crisp (200–300ms spring or ease-out), animate only compositor-friendly properties (`transform`, `opacity`), never block input while animating, and collapse motion to subtle opacity fades when `prefers-reduced-motion` is active.
- **Mapping:**
  - **Log Trade / Review / Autopsy:** Use 200–260ms smooth spring transitions for `NyTimePicker` popover open/close, progressive disclosures, and Autopsy subpage pushes; respect `useReducedMotion()` everywhere.

### 12. Scannable Narrative Structure in Review & Autopsy (Things 3 + Stripe)
- **Principle:** Post-trade reflection and autopsy should read like a calm, coherent story rather than a raw database dump. Surface compact trade facts up front in Review, and in Autopsy pair the result hero with chronological execution milestones (including a progressive-disclosure Trade Timeline for SL trails, partials, and post-exit context).
- **Mapping:**
  - **Review (`autopsy.tsx`):** Show a refined, single-line trade-facts header (Instrument, Direction, P&L, R, Entry→Exit prices/times) so the trader has full context while answering the 5 reflection questions.
  - **Trade Autopsy (`entry-detail-modal.tsx`):** Present Result → Execution Facts → Verdict → Stop Trail / Peak Profit / Compact Trade Timeline (expandable) → Story Rows (Review, Plan, Rules, Limit, News, Lessons, Notes).

### 13. Accessible Focus Visibility & Contrast ≥ 4.5:1 (Apple HIG Accessibility)
- **Principle:** Every interactive element must display a clear, high-contrast keyboard focus ring (`focus-visible:ring-2 focus-visible:ring-gold/70 focus-visible:ring-offset-1`), maintain ≥ 4.5:1 text contrast on dark surfaces, and carry accurate ARIA roles (`role="dialog"`, `role="listbox"`, `aria-selected`, `aria-label`).
- **Mapping:**
  - **All Three Views + `NyTimePicker`:** Audit text colors against `--surface` (`#131317`) and `--raised` (`#1b1b21`); ensure `--ink` (`#f4f1ea`, ~16:1), `--muted` (`#a8a399`, ~7.2:1), and `--gold` (`#d8b36a`, ~9.3:1) pass WCAG AA/AAA, and keep interactive labels above `--faint` where contrast matters.

### 14. Squint-Test & Grayscale-Test Verification (Apple HIG Clarity)
- **Principle:** A layout succeeds when (a) squinting still reveals a clear #1 focal point (P&L hero), grouped sections, and primary CTA, and (b) viewing in grayscale still distinguishes selected vs. unselected controls, active step, and hierarchy without relying solely on hue.
- **Mapping:**
  - **Verification Gate:** During the live visual loop in Phase C, capture screenshots of Log Trade, Review, and Autopsy at 1440×900 and 1920×1200 and verify both contrast/squint hierarchy and grayscale legibility.

---

## Quick Plan Overlay Addendum (Apple HIG — Compact Sheets, Controls, Progress, Focus & Motion)

Research distilled from Apple Human Interface Guidelines for **Sheets**, **Progress Indicators**, **Focus and Selection**, **Keyboards**, and **Reduced Motion**, applied specifically to the floating 360–400px TradingView Quick Plan overlay (principles only; strict gold-on-black Edgebook palette):

1. **Nonmodal Floating Sheet & Minimal Grabber Chrome (HIG: Sheets)**
   - A supplementary companion panel over a live trading chart should behave like a compact nonmodal sheet/popover — never mimic macOS desktop window traffic lights (`red/yellow/green` dots).
   - Use a slim centered drag handle (`grabber`) plus minimal, low-noise `Minimize` and `Close` icon buttons, and group or tooltip/label secondary utilities (Capture Chart, Hide 6s, Settings) so every control's purpose is immediately discoverable without cluttering the 360–400px header.
2. **Single Quiet Status Indicator (HIG: Progress Indicators)**
   - Never display duplicate status badges in nested frames. Surface **one** unobtrusive sync dot in the panel header representing four clear states (`synced`, `syncing`, `offline`, `conflict`), revealing timestamps, queue depth, and retry/conflict details only on hover or tap.
3. **Determinate Segmented Progress Bar (HIG: Progress Indicators)**
   - Replace verbose `"Step 1 of 6"` text counters with a slim, determinate segmented progress bar positioned consistently at the top of the sheet. Keep full step names accessible via `aria-label` / `aria-valuetext` and tooltips so screen readers and hover users know the exact step without visual noise.
4. **Strict Gold-Only Accent & Zero Label Clutter (HIG: Dark Mode & Clarity)**
   - Remove decorative per-label green checkmarks and redundant `(optional)` suffixes. Reserve champagne gold (`--gold`, `#d8b36a`) as the sole UI accent (active segment, selection states, focus rings, flat primary Continue pill with zero outer glow). Restrict green (`--profit`) and red (`--loss`) strictly to profit/loss figures and Long/Short direction.
5. **Scroll Edge Masks, Sticky Blurred Footer & Keyboard Focus Clearance (HIG: Sheets & Focus)**
   - Apply subtle top/bottom alpha fade masks to the scrollable body and pair them with a sticky translucent blurred footer (`backdrop-filter: blur(18px)`) so content never clips with a harsh horizontal cut.
   - Increase `scroll-padding-bottom` and programmatically call `scrollIntoView({ block: "nearest" })` on input focus so the active text field or cursor is never obscured behind the sticky footer.
6. **Purposeful 200–300ms Spring Motion, Visible Focus & Reduced-Motion Parity (HIG: Motion & Accessibility)**
   - Keep panel expand/collapse, HUD transitions, and step changes crisp at 200–300ms using spring/ease-out curves (`transform`, `opacity`).
   - Honor `@media (prefers-reduced-motion: reduce)` by collapsing transforms to instant/opacity fades.
   - Maintain WCAG AA contrast (≥ 4.5:1) across all text/chips and render clear `:focus-visible` gold outlines in logical Tab order.
7. **Unobtrusive Minimized Pill & Live Trade HUD (HIG: Live Activities / Compact Panels)**
   - When minimized with no open position, collapse to a slim draggable pill that stays clear of price action and remembers its exact position and expanded dimensions.
   - When a position is **OPEN** on TradingView, transition into a high-signal **Live Trade HUD** showing Direction, Qty, Entry, Live P&L, SL, TP, live Hold Timer (tabular numerals), Trail Count, Partials Taken, and quick actions (Capture, Expand to Full Flow) — expanding smoothly back into the full Quick Plan flow on tap.
