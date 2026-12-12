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
- [ ] Audit `daily-bias-visuals.tsx`, `daily-bias-panel.tsx`, `liquid-glass-tokens.ts`
- [ ] Extract shared primitives:
  - [ ] `SegmentedControl` (sliding thumb, spring, 36–40px / slim variants)
  - [ ] `InsetGroup` / `InsetRow` (44px rows, hairline dividers, grouped surface)
  - [ ] `IconBadge` (tinted icon badge)
  - [ ] `GlassCard` (19px radius, specular top edge, `-webkit-backdrop-filter` Safari helper)
  - [ ] `Pill`
  - [ ] Spring presets + reduced-motion helpers + numeric/tabular type style
- [ ] Screenshot Plan stage **before** at `1440x900` and `393x852` (dark & light)
- [ ] Wire Plan stage to shared primitives ONLY if pixel-identical; screenshot **after** and verify zero diff

### A1: P&L Hero
- [ ] Screenshot Log trade **before**
- [ ] Reproduce and diagnose caret bug in Safari (1–7 digits, decimals, arrows, backspace, select-all, paste) + time field caret
- [ ] Fix root cause so caret sits right after last typed digit, baseline-aligned with `$` prefix, gold caret, zero layout jump
- [ ] Remove `+/-` pill; automatic sign from entry/exit/side, typing `-` works, tapping sign glyph flips it, green/red number + glow cross-fade
- [ ] Calmer hero: less chrome, tabular numerals, subtle sign-change transition

### A2: Direction, Entry, Exit
- [ ] Long/Short: shared `SegmentedControl` (slim, sliding thumb)
- [ ] Entry and Exit cards on `GlassCard`: consistent heights, clear price field, tidy time row; remove `"27 min"` chip between them
- [ ] Clock-like time picker popover: iOS-style wheel picker (hour/minute columns, snap, momentum, tick feedback), typed entry, arrow keys ±1m (Shift = ±15m), `Now` & `Done`, NY timezone + date, analog clock icon reflecting chosen time, exit-after-entry validation (incl. overnight), `Esc` / outside click closes and returns focus

### A3: Hold Time Field
- [ ] Separate `Hold time` card next to Entry/Exit: auto-computed from entry/exit times, manually editable (`h/m/s`) when times unknown
- [ ] Optional stored field with source (`auto` | `manual`); legacy trades compute on read when missing
- [ ] Display in entry detail, journal rows/tiles, and trade stats; document analysis opportunities

### A4: Context, Sections, Footer
- [ ] Merge `Plan · Bullish`, `since last`, `#N today` into one quiet caption line under header (keep data)
- [ ] SL/TP and MFE/MAE: `InsetGroup` rows, compact fields, floating labels, spring expand/collapse
- [ ] Exit reason (`Hit TP`, `Trailed SL`, `Stop Loss`, `Breakeven`, `Manual close`): compact segmented control or menu
- [ ] Footer: refined Save trade (keep shortcut hint), calm disabled state, short checkmark morph success animation
- [ ] Manual/Import toggle in header uses shared `SegmentedControl`; Import works identically

### Phase A Exit Criteria
- [ ] Verified live in Safari at `375x667`, `393x852`, `430x932`, `360x800`, `1440x900`, `1024x768` (dark & light)
- [ ] Caret proven fixed with typing tests
- [ ] Hold time stored & shown; legacy trades render identically
- [ ] Plan stage unchanged (pixel-identical before/after)
- [ ] Typecheck and unit tests green (mocked store for save)
- [ ] Before/after evidence gallery in `docs/premium-ui/evidence/` (balances/IDs blurred)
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
