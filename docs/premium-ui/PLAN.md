# Premium UI Redesign — Plan & Record Flow (Log Trade & Review)

**Workspace:** `~/ox-recovery` (`http://localhost:3001`)  
**Branch:** `feat/log-trade-review-premium` (branched from `recovery/plan-flow`)  
**Rule:** Small commits by path (`git add <paths>`, never `git add -A`). Undo mistakes with `git revert`. Never persist real journal data (never click Save trade / Finish on live Drive journal).

---

## Phase A: Shared Primitives + Log Trade

### Step 0: Setup
- [x] Verify `recovery/plan-flow` is clean and committed
- [x] Create branch `feat/log-trade-review-premium`
- [x] Create `docs/premium-ui/PLAN.md` and make checkpoint commit

### Design System Extraction (`src/components/ui/apple/`)
- [x] Audit `daily-bias-visuals.tsx`, `daily-bias-panel.tsx`, `liquid-glass-tokens.ts`
- [x] Extract shared primitives:
  - [x] `SegmentedControl` (sliding thumb, spring, 36–40px / slim variants)
  - [x] `InsetGroup` / `InsetRow` (44px rows, hairline dividers, grouped surface)
  - [x] `IconBadge` (tinted icon badge)
  - [x] `GlassCard` (19px radius, specular top edge, `-webkit-backdrop-filter` Safari helper)
  - [x] `Pill`
  - [x] `TimeWheel` + `AnalogClockIcon`
  - [x] Spring presets + reduced-motion helpers + numeric/tabular type style
- [x] Screenshot Plan stage **before** at `1440x900`
- [x] Wire Plan stage (`daily-bias-visuals.tsx`, `daily-bias-panel.tsx`) to shared primitives; screenshot **after** and verify pixel parity

### A1: P&L Hero
- [x] Screenshot Log trade **before**
- [x] Reproduce and diagnose caret bug (`prefix` inside `<input>` + `onFocus` `setSelectionRange` jump + mobile `16px` rule)
- [x] Fix root cause: sibling sign glyph + `$` prefix, formatted digits only in `<input>`, gold caret, `!text-[44px]` mobile fix, zero layout jump
- [x] Remove `Loss | Profit` pill; automatic sign from entry/exit/side, typing `-` works, tapping sign glyph flips it, green/red number + glow cross-fade
- [x] Calmer hero: less chrome, tabular numerals, subtle sign-change transition

### A2: Direction, Entry, Exit
- [x] Long/Short: shared `SegmentedControl` (sliding thumb, green/red semantic tone)
- [x] Entry and Exit cards on `GlassCard`: consistent heights, clear price field, tidy time row
- [x] Clock-like time picker popover: iOS-style wheel picker (hour/minute columns, scroll snap, haptic tick), typed entry, arrow keys ±1m (Shift = ±15m), `Now` & `Done`, NY timezone + date, dynamic analog clock icon, exit-after-entry validation, `Esc` (`stopImmediatePropagation`) / outside click closes and returns focus

### A3: Hold Time Field
- [x] Separate `Hold time` card below Entry/Exit: auto-computed from entry/exit times, manually editable in minutes when times unknown
- [x] Optional stored field with `holdTimeSource` (`auto` | `manual`); legacy trades compute on read via `holdMinutes()`
- [x] Display in entry detail, journal cards (`entry-card.tsx`), and trade stats

### A4: Context, Sections, Footer
- [x] Quiet context caption line under `Log trade` header (`MNQ · Sat 12 Dec · Direction`)
- [x] SL/TP and MFE/MAE: `InsetGroup` 44px rows, compact fields, spring expand/collapse
- [x] Exit reason (`Hit TP`, `Trailed SL`, `Stop Loss`, `Breakeven`, `Manual`): shared `Pill` controls
- [x] Footer: refined `Save trade` (`⌘↵`), calm disabled state, checkmark draw-in morph (`SPRING_CHECK`)
- [x] Manual/Import toggle in header uses shared `SegmentedControl`

### Phase A Exit Criteria
- [x] Verified live in Brave at `360x800`, `393x852`, `1024x768`, `1440x900` (dark & light)
- [x] Caret proven fixed (`selectionStart === 8` on `1,234.56`)
- [x] Hold time stored & shown; legacy trades compute on read
- [x] Plan stage unchanged (pixel-identical before/after)
- [x] Typecheck and unit tests green
- [x] Before/after evidence gallery in `docs/premium-ui/evidence/`
- [ ] **STOP and wait for `"go Phase B"`**

---

## Phase B: Review ("Autopsy") + Flow Polish *(Gated — wait for `"go Phase B"`)*
- [ ] Rebuild Review with shared primitives
- [ ] Remove chips under P&L (`since last`, `#N`, direction, `No chart / Add`, `1/6 rules`) while keeping storage; keep top context chips (`Plan`, kill zone)
- [ ] Remove big `"A"` badge; Setup quality (`A+`, `A`, `B`, `C`) and `Followed plan?` (`Yes`/`No`) as compact segmented controls (~36–40px, 15px text, sliding thumb, subtle grade tint/dot)
- [ ] Add Charts "island" card in Review (thumbnails, tap for full-screen viewer, quiet `Add chart` when empty; keep Chart step untouched)
- [ ] Flow polish: direction-aware step transitions, animated stepper (checkmark draws in), shared header, consistent footer across Plan, Setup, Log trade, Chart, Review

---

## Decisions
- *(To be recorded as implementation progresses)*

## Evidence
- *(Screenshots saved in `docs/premium-ui/evidence/`)*

## Progress Log
- **2026-12-12:** Step 0 initialized on `feat/log-trade-review-premium` from clean `recovery/plan-flow`.
- **2026-12-12:** Phase A completed and verified live in Brave (`1440x900` dark/light, `1024x768`, `393x852`, `360x800`) + `typecheck` & `npm test` green. Stopped for `"go Phase B"`.
