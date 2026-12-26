# Month 1, Lesson 1 — Graphic-Novel Storyboard (`Elements Of A Trade Setup`)

**Experience Split**:
- **A) LEARN**: Pure illustrated graphic-novel story scrolled smoothly from top to bottom. **Zero candlestick charts.** Full-screen dark canvas (`#08080b`), no sidebar/tabs, no Next/Back buttons, max 25 words per screen, varied graphic-novel compositions (never 3 consecutive screens with the same layout).
- **B) REPLAY PRACTICE**: Golden `"Let's practice"` button at the end launches Edgebook's existing Replay (`/backtesting/session?replay=1`) with real LSE market data.

**Recurring Cast** (`public/learn/characters/cast-sheet.png`):
- **Nadia** — Harbor pilot. Dark navy double-breasted coat, gold collar clasp, hair in a neat bun. Calm, observant mentor.
- **Devon** — Apprentice navigator. Olive waxed jacket, grey ribbed sweater, field notebook. Eager, learns by making one costly mistake.

**Fixed Market-State Color & Icon Grammar** (`src/components/practice/learn-icons.tsx`):
- `Consolidation` — Blue `#6ea8fe` · Parallel rails + center dot · Tool: `Equilibrium (Bodies)`
- `Expansion` — Green `#49b675` · Up-right impulse arrow · Tool: `Order Block`
- `Retracement` — Gold `#d8b36a` · Orderly pullback arrow · Tool: `Fair Value Gap / Void`
- `Reversal` — Red `#e06c75` · Sweep & U-turn · Tool: `Liquidity Pool / Stop Run`

> **Step 2 Preview Scope**: Screens **1 through 5** (plus the preview end recap with `"Let's practice"`) are built and verified in Safari first. Screens **6 through 15** follow after approval.

---

## Story Screens (Full Lesson 1 Map)

### Screen 1 — The Still Basin *(Built in Step 2)*
- **Transcript**: `[00:56]–[01:47]` (Setup needs context, not random guessing)
- **Layout**: `full-bleed-left` — Edge-to-edge full-screen illustration (`screen-01-still-water.png`), narration anchored in the dark water negative space on the left.
- **Picture**: Nighttime stone harbor lock. Both heavy wooden gates shut. Devon leans over a bollard beside his wooden skiff; Nadia stands calmly behind him.
- **Narration (19 words)**: Devon wants his skiff through the lock before dawn. The basin sits dead still. He has no **context** yet.
- **Icons / Diagram**: Subtle blue `ConsolidationIcon` pulse beside the calm-water watermark.
- **ICT Term**: Not named yet (shown first).

### Screen 2 — Two Ways to Read Water *(Built in Step 2)*
- **Transcript**: `[01:21]–[01:47]` (Random signal vs. reading the lock's framework)
- **Layout**: `two-panel-split` — Two tall graphic-novel panels side by side (60/40 asymmetric width), short narration beneath the seam.
- **Picture**:
  - Left panel (`screen-02a-compass.png`): Close-up of Devon's hand holding a spinning pocket compass over rippling black water — useless without knowing the lock schedule.
  - Right panel (`screen-02b-gauge.png`): Nadia's gloved hand pointing at the stone tide-gauge wall with three lit depth marks.
- **Narration (18 words)**: Guessing from one twitchy dial fails. Every real crossing starts by reading the harbor's **framework** before untying.
- **Icons / Diagram**: Mini contrast badge (`Guess` crossed vs. `Framework` gold dot).

### Screen 3 — The False Ripple *(Built in Step 2)*
- **Transcript**: `[04:08]–[04:41]`, `[09:04]–[09:57]` (Never act in stillness; the first twitch traps eager sailors)
- **Layout**: `closeup-right` — Tight 62% left visual crop of the water & bow, open dark canvas on the right with large editorial typography.
- **Picture** (`screen-03-false-ripple.png`): A sudden small sluice jet hisses under the right gate. Devon lunges to cast off the rope; his skiff swings nose-first toward the stone wall while Nadia reaches out to stop him.
- **Narration (20 words)**: A tiny hiss ripples the basin. Devon unties too early—and the **mistake** slams his bow against the stone wall.
- **Icons / Diagram**: Red `ReversalIcon` warning arrow showing the sudden feint.

### Screen 4 — Check: What Should Devon Do? *(Built in Step 2 — Tap-a-Picture Question)*
- **Transcript**: `[04:08]–[04:41]` (Wait in consolidation; never trade the chop)
- **Layout**: `tap-picture-question` — Full-width 2-image visual choice (no text boxes, no Zone A/B/C pills). Student taps one of the two illustrated scenes directly.
- **Question (12 words)**: The lock gates are still shut. **Tap** the smarter move for Devon.
- **Picture Choices**:
  - Left (`screen-04a-wait.png`): Rope looped tight around the stone bollard, lantern steady, waiting for the gates to crack. *(Correct)*
  - Right (`screen-04b-row.png`): Oars splashing furiously in choppy trapped basin water going nowhere. *(Trap)*
- **Feedback on Tap**: Reveals the first ICT term — blue `Consolidation` badge: *"Still water is **Consolidation**. Wait until the gates reveal direction."*

### Screen 5 — Inside the Lock-Master's Tower *(Built in Step 2)*
- **Transcript**: `[04:48]–[06:36]` (Interbank Price Delivery Algorithm — 90% electronic, deliberate, leaves readable clues)
- **Layout**: `wide-strip` — Dramatic 21:9 panoramic strip cutting across the full viewport width, with narration floating cleanly above and a 4-state symbol strip below.
- **Picture** (`screen-05-tower.png`): Looking up through glass into the harbor control tower above the lock: glowing brass valves, automated gears, and a dark control board governing every gate release.
- **Narration (21 words)**: Nothing here moves by luck. An automated engine—the **Algorithm**—runs the lock, and every release leaves four clear **clues**.
- **Icons / Diagram**: Minimal horizontal row of the 4 fixed state icons (`Consolidation`, `Expansion`, `Retracement`, `Reversal`) in their locked colors.

---

### Screen 6 — The Midline of Still Water *(After Step 2 Approval)*
- **Transcript**: `[17:08]–[18:08]` (Consolidation defined by bodies, not wicks; Equilibrium = 50% midpoint)
- **Layout**: `object-cutout` — Isolated stone lock-wall tide gauge centered on pure dark canvas with animated glowing blue upper/lower body rails and a bright midpoint mark; splash spray outside the rails fades out.
- **Narration (22 words)**: Ignore stray spray at the edges. Measure only the solid waterline. Its exact halfway mark is **Equilibrium**.
- **Icons / Diagram**: Blue `ConsolidationIcon` + simple body-vs-splash diagram.

### Screen 7 — The First Real Surge *(After Step 2 Approval)*
- **Transcript**: `[07:35]–[09:57]`, `[10:25]–[11:15]` (All moves begin from Consolidation -> Expansion)
- **Layout**: `full-bleed-right` — Full-screen illustration of the heavy lock gates swinging wide and a clean green-lit current rushing outward; text anchored top-right.
- **Narration (19 words)**: The main gates finally unlatch. Water surges straight out from the midline—this fast break is **Expansion**.
- **Icons / Diagram**: Green `ExpansionIcon` + directional flow arrow from blue `Consolidation`.

### Screen 8 — The Launch Stone *(After Step 2 Approval)*
- **Transcript**: `[11:15]–[12:30]` (Expansion couples with Order Block — last opposing push right before surge near equilibrium)
- **Layout**: `asymmetric-left` — Narration on the left, tall portrait illustration on the right showing the carved dark launch stone right where the current flipped from backward swirl to forward surge.
- **Narration (22 words)**: Right before the surge, one last backward swirl marks where heavy gates pushed off. That launch point is an **Order Block**.
- **Icons / Diagram**: Green `ExpansionIcon` paired with `Order Block` symbol.

### Screen 9 — Check: Spot the Launch Point *(After Step 2 Approval — Tap-a-Picture Question)*
- **Transcript**: `[11:30]–[12:30]`
- **Layout**: `tap-picture-question` — Two illustrated panels: (A) chasing far out in whitewater foam vs. (B) waiting at the calm stone step just above the midline.
- **Question (12 words)**: The surge has already left. **Tap** where Nadia tells Devon to wait.

### Screen 10 — The Calm Backwash *(After Step 2 Approval)*
- **Transcript**: `[13:01]–[15:36]` (Retracement couples with Fair Value Gaps & Liquidity Voids)
- **Layout**: `wide-strip` — Panoramic top-down channel strip showing the fast surge leaving empty air-pockets behind eddies, then water smoothly gliding back to fill them.
- **Narration (23 words)**: A fast surge skips pockets of channel. Water always slides back to refill those gaps—that orderly pullback is **Retracement**.
- **Icons / Diagram**: Gold `RetracementIcon` + `Fair Value Gap / Void` pocket icon.

### Screen 11 — The Sluice Trap *(After Step 2 Approval)*
- **Transcript**: `[15:43]–[17:01]` (Reversal couples with Liquidity Pools & Stop Runs)
- **Layout**: `two-panel-split` — Left: eager boats crowding just beyond the outer buoy. Right: a sudden fake drop sweeps their moorings, then snaps sharply the other way.
- **Narration (22 words)**: Crowds park just past old buoys. A quick sweep clears their lines, then snaps opposite—a **Stop Run** sparks **Reversal**.
- **Icons / Diagram**: Red `ReversalIcon` + `Liquidity Pool / Stop Run`.

### Screen 12 — Check: Which State Is This? *(After Step 2 Approval — Tap-a-Picture Question)*
- **Transcript**: `[07:35]–[08:36]` (State sequence check)
- **Layout**: `tap-picture-question` — Three visual cards (Calm refill pocket / Fake buoy sweep / Locked flat basin); tap the one showing **Retracement**.

### Screen 13 — The Four-Step Map *(After Step 2 Approval)*
- **Transcript**: `[07:35]–[08:36]` (Consolidation -> Expansion -> Retracement/Reversal/Consolidation)
- **Layout**: `object-cutout` — Clean edge-to-edge illustrated harbor flow map (no candlesticks!) showing the four connected water states and their four coupled tools.
- **Narration (19 words)**: Every tide starts in stillness, breaks with force, and refills or flips. Four states. Four **tools**. Zero guesswork.

### Screen 14 — Devon's Clean Crossing *(After Step 2 Approval)*
- **Transcript**: `[18:48]–[20:09]` (One bread-and-butter setup is enough)
- **Layout**: `full-bleed-left` — Dawn breaking over open dark sea beyond the harbor walls. Devon's skiff glides cleanly out into open water; Nadia gives a quiet nod from the pier.
- **Narration (20 words)**: Next tide, Devon waits out the fake-out, rides the calm refill, and sails clear. One **setup** is all you need.

### Screen 15 — Visual Recap & Launch Replay *(Preview version included in Step 2)*
- **Transcript**: `[19:30]–[20:16]`
- **Layout**: `visual-recap` — Clean full-width 4-tile visual state/tool matrix (icon + state + coupled ICT tool, zero walls of text) + prominent golden **`Let's practice`** button that opens Edgebook's existing Replay (`/backtesting/session?replay=1`) loaded with real `NQ` market candles.
