# ICT Concept Engine — Lecture-Accuracy Rule Audit (Phase A)

**Date**: 2026-12-13  
**Branch**: `feature/device-sync-fixes`  
**Scope**: Every concept in `CONCEPT_CATALOG.md`, every step of the NY 9:30 Open Checklist (Steps 1–6), and Trade Plan Management, verified against the 124 ingested mentor lecture files (`AI-Learning-Environment`), 21 golden positive/negative/edge test fixtures (`tests/concept-engine/rule-audit.test.ts`), and 3 real replay days (`Tue Dec 1`, `Wed Dec 2`, `Thu Dec 3, 2026`) on `MNQ + MES` in Safari.

## Summary

- **Audited**: 19 concept & model rules
- **PASS**: 12
- **FAIL (fixed)**: 6
- **UNCLEAR**: 1 (`Reflected FPFVG` — absent from all 124 mentor lecture files; skipped and tracked in `OPEN_QUESTIONS.md`)

| # | Concept / Rule | Result |
| :--- | :--- | :--- |
| 1 | Order Block (OB) + Mean Threshold (MT) | **FAIL (fixed)** |
| 2 | Fair Value Gap (FVG / BISI / SIBI) + CE | **PASS** |
| 3 | Inversion Fair Value Gap (IFVG) | **PASS** |
| 4 | Breaker Block | **FAIL (fixed)** |
| 5 | Mitigation Block | **FAIL (fixed)** |
| 6 | First Presented Fair Value Gap (FPFVG) | **PASS** |
| 7 | Reflected FPFVG | **UNCLEAR** |
| 8 | RTH Opening Range Gap (RTH ORG) + CE | **PASS** |
| 9 | Daily Suspension Block (`1D` only) | **PASS** |
| 10 | Volume Imbalance (VI) | **FAIL (fixed)** |
| 11 | Liquidity Void + 50% Equilibrium | **FAIL (fixed)** |
| 12 | Liquidity Pools (EQH / EQL / PDH / PDL / PWH / PWL) | **PASS** |
| 13 | Displacement | **PASS** |
| 14 | Market Structure Shift (MSS) | **PASS** |
| 15 | Dealing Range & Optimal Trade Entry (OTE) | **PASS** |
| 16 | Session Levels & Clocks | **PASS** |
| 17 | Intermarket SMT Divergence (ES vs NQ) | **PASS** |
| 18 | NY 9:30 Open Checklist (Steps 1–6) | **FAIL (fixed)** |
| 19 | Trade Plan Management (Stop, R:R, Partials, A++) | **PASS** |

---

## 1. Order Block (OB) + Mean Threshold (MT) — FAIL (fixed)

- **Mentor rule**: A bullish Order Block is the last consecutive down-close candle (or cluster) right before a displacement move up that breaks market structure (MSS). A bearish Order Block is the mirror (last up-close candle(s) before a displacement break down). The zone runs from the body open to the wick extreme, and the **Mean Threshold (MT)** is the 50% midpoint of the **candle body** (not the wicks). Price stays valid as long as bodies respect MT; closing a body past the far edge invalidates it.
- **Counts when**: A confirmed Market Structure Shift occurs **with real displacement** (large impulsive body, not a weak drift), and at least one opposing-color candle sits immediately before the impulse leg.
- **Does NOT count when**: Price drifts through a prior swing high or low on small, low-energy candles with no displacement.
- **Result**: **FAIL (fixed)**
  - *Before*: The detector emitted Order Blocks on **any** MSS swing break, even when the breaking candle had no displacement (weak chop closes).
  - *After*: Order Block detection now strictly requires `isDisplacement === true` on the breaking move (`src/lib/concept-engine/detectors/blocks.ts`). Verified with golden positive/negative fixtures and Safari `Full` density check (`4H Bull OB`, `1H Bull OB`, `5M Bear OB`).
- **Lecture citation**: 2016 ICT Core Content — Month 04, Lecture 02 (*Order Blocks & Mean Threshold*); Month 04, Lecture 03 (*Validating Order Blocks*).

---

## 2. Fair Value Gap (FVG / BISI / SIBI) + Consequent Encroachment (CE) — PASS

- **Mentor rule**: A 3-candle price imbalance where candle 1's wick and candle 3's wick do not overlap, leaving an open price pocket around candle 2's impulsive body. **BISI** (Buyside Imbalance Sellside Inefficiency) is bullish (`candle 3 low > candle 1 high`); **SIBI** (Sellside Imbalance Buyside Inefficiency) is bearish (`candle 3 high < candle 1 low`). **Consequent Encroachment (CE)** is the exact 50% midpoint of that gap.
- **Counts when**: All three candles are **closed** (zero lookahead — never drawn while candle 3 is still forming), and there is a genuine non-zero wick gap between candle 1 and candle 3.
- **Does NOT count when**: Candle 3's wick overlaps candle 1's wick, or candle 3 has not yet closed.
- **Result**: **PASS** — Exact 3-candle wick gap geometry, exact 50% CE midline, strict bar-close confirmation, and CE tap reactions verified in both tests and Safari.
- **Lecture citation**: 2016 ICT Core Content — Month 04, Lecture 04 (*Liquidity Voids & Fair Value Gaps*); 2022 Mentorship (*BISI / SIBI & Consequent Encroachment*).

---

## 3. Inversion Fair Value Gap (IFVG) — PASS

- **Mentor rule**: When price closes a **candle body** completely through the far (distal) edge of an active FVG, that gap flips polarity — a broken bullish BISI becomes bearish resistance, and a broken bearish SIBI becomes bullish support. A wick piercing through and snapping back does **not** invert the gap.
- **Counts when**: A closed candle's body closes beyond the distal edge of an active BISI, SIBI, or FPFVG.
- **Does NOT count when**: Price only wicks past the distal edge and closes back inside or on the original side of the gap.
- **Result**: **PASS** — Body-close inversion vs. wick-rejection hold verified in golden fixtures and observed live on `Tue Dec 1` (`Tue FPFVG` → `Tue FPFVG IFVG` on MES).
- **Lecture citation**: 2022 / 2023 ICT Mentorship (*Inversion Fair Value Gaps*).

---

## 4. Breaker Block — FAIL (fixed)

- **Mentor rule**: A **Bullish Breaker** forms when price makes a swing high, runs stops below an old low (liquidity sweep), and then displaces up through that intervening swing high. The Breaker zone is the **last/highest up-close candle** at that broken swing high, using its **entire range (low wick to high wick)**. A **Bearish Breaker** is the mirror: a stop run above an old high followed by displacement below the intervening swing low, using the **entire range** of the last down-close candle at that swing low.
- **Counts when**: There is a genuine liquidity sweep (stop run) first, followed by a displacement break through the intervening swing, using the single opposing candle's full wick-to-wick range.
- **Does NOT count when**: There was no prior stop run (that is a Mitigation Block, not a Breaker), or when the break lacks displacement.
- **Result**: **FAIL (fixed)**
  - *Before*: The detector blended multiple consecutive opposing candles and clipped the box to body-open-to-wick (Order Block geometry) instead of the single candle's full wick-to-wick range.
  - *After*: Now selects the single last opposing candle at the broken swing and spans its **entire range** (`wickLow` to `wickHigh`) (`src/lib/concept-engine/detectors/blocks.ts`). Verified in golden fixtures and across `Dec 1`, `Dec 2`, and `Dec 3` in Safari (`5M Bull Breaker`, `15M Bear Breaker`, `15M Bull Breaker`).
- **Lecture citation**: 2016 ICT Core Content — Month 04, Lecture 05 (*Breaker Block*, `[07:46–07:54]`, `[09:12–09:24]`).

---

## 5. Mitigation Block — FAIL (fixed)

- **Mentor rule**: A **Bearish Mitigation Block** forms on a failure swing (M-pattern): price fails to take out the prior high (no stop run), then breaks below the short-term low between the two highs. Focus on the **last down-close candle** at that broken short-term low, using its **entire body (open to close)** — not the wicks. A **Bullish Mitigation Block** is the mirror (W-pattern failure swing above a short-term high, using the **entire body** of the last up-close candle at that high).
- **Counts when**: Price prints a failure swing (no stop run of the outer swing) and displaces through the intervening swing, using the single opposing candle's body (`bodyLow` to `bodyHigh`).
- **Does NOT count when**: Price swept the outer high/low first (that is a Breaker Block, not a Mitigation Block).
- **Result**: **FAIL (fixed)**
  - *Before*: The detector blended multiple opposing candles and used body-to-wick geometry instead of the single candle's body-only range.
  - *After*: Now selects the single last opposing candle at the broken swing and spans its **entire body** (`bodyLow` to `bodyHigh`) (`src/lib/concept-engine/detectors/blocks.ts`). Verified in golden fixtures and live in Safari (`5M Bear Mit`, `15M Bear Mit`, `15M Bull Mit`, `1H Bull Mit`).
- **Lecture citation**: 2016 ICT Core Content — Month 04, Lecture 04 (*Mitigation Blocks*, `[13:45–13:55]`, `[14:29–14:35]`).

---

## 6. First Presented Fair Value Gap (FPFVG) — PASS

- **Mentor rule**: The very first `1m` Fair Value Gap formed after the `09:30` ET equities open. To qualify as a model key level, the displacement creating it must have taken nearby `1m` liquidity (a local swing high/low or EQH/EQL); otherwise it is marked unqualified (drawn faded and excluded from the model). It carries forward across days with a trading-day age label (`"Mon FPFVG, 3d old"`) until a candle body closes through its distal edge, at which point it flips to an `IFVG`.
- **Counts when**: First closed 3-candle `1m` FVG with candle 1 at or after `09:30` ET; qualified when backed by a nearby `1m` liquidity sweep.
- **Does NOT count when**: Formed before `09:30` ET, still forming (candle 3 unclosed), or a second/later FVG on the same day.
- **Result**: **PASS** — Qualified vs. unqualified distinction, zero-lookahead on `09:30` bar, carry-forward age labels, CE tap reactions, and body-close IFVG flip all verified.
- **Lecture citation**: 2024 / 2025 ICT Mentorship (*First Presented Fair Value Gap — NY 09:30 Open*).

---

## 7. Reflected FPFVG — UNCLEAR

- **Mentor rule**: *Not defined in the 124 ingested mentor lecture files.*
- **Counts when / Does NOT count when**: Undetermined — no mentor lecture in `AI-Learning-Environment` defines how a Reflected FPFVG is constructed or invalidated.
- **Result**: **UNCLEAR** — Intentionally skipped (not guessed). Logged in `docs/concept-engine/OPEN_QUESTIONS.md`. Because `NY_OPEN_KEY_LEVEL_REGISTRY` is config-driven, adding it later requires only your rule definition and a single detector entry.
- **Lecture citation**: None found across the 124 ingested files.

---

## 8. RTH Opening Range Gap (RTH ORG Gap) + CE — PASS

- **Mentor rule**: The overnight gap between the prior Regular Trading Hours close (`16:00` ET, `PDC`) and the current day's RTH open (`09:30` ET), with its 50% Consequent Encroachment midline. Acts as a primary intraday magnet and NY 9:30 key level.
- **Counts when**: A non-zero gap exists between prior `16:00` ET close and `09:30` ET open, revealed only once `09:30` ET arrives (zero lookahead).
- **Does NOT count when**: Before `09:30` ET on the current trading day, or when prior `16:00` ET close and `09:30` ET open are identical.
- **Result**: **PASS** — Exact `16:00 → 09:30` bounds, 50% CE dashed line, and zero-lookahead verified in tests and across all 3 Safari days (`Tue RTH ORG`, `Wed RTH ORG`, `Thu RTH ORG`).
- **Lecture citation**: 2023 / 2024 ICT Index Futures Mentorship (*New Day / RTH Opening Gap & CE*).

---

## 9. Daily Suspension Block (`1D` only) — PASS

- **Mentor rule**: Strictly a **Daily (`1D`)** candle (or tight 1–2 day cluster) visually suspended between a Daily void/gap below it and a Daily void/gap above it. Never drawn on intraday timeframes as an intraday block — instead, confirmed Daily Suspension Blocks project downward onto lower timeframes with a trading-day age label (`"Daily Suspension Block, Nd old"`). Invalidated only when a subsequent Daily candle body closes fully through it.
- **Counts when**: Daily (`1D`) candles only, with gaps on both sides, revealed only after the completing Daily candle closes (zero lookahead).
- **Does NOT count when**: On `1m`, `5m`, `15m`, `1h`, or `4h` candles, or before the completing Daily bar closes.
- **Result**: **PASS** — Strictly `1D`-only detection, downward LTF projection, age labeling, and Daily-body invalidation verified.
- **Lecture citation**: 2025 ICT Mentorship (*Daily Suspension Block*).

---

## 10. Volume Imbalance (VI) — FAIL (fixed)

- **Mentor rule**: A small gap strictly between two adjacent **candle bodies** (candle 1's close and candle 2's open do not touch), even though their wicks still overlap (if wicks do not overlap at all, that is a true price gap). Appears only after candle 2 closes.
- **Counts when**: Two consecutive **closed** candles have non-overlapping bodies with overlapping wicks.
- **Does NOT count when**: Bodies touch or overlap, wicks do not overlap at all, or the second candle is still forming.
- **Result**: **FAIL (fixed)**
  - *Before*: The detector emitted a Volume Imbalance as soon as candle 2 **opened** (`confirmedAt: candles[i].time`) while candle 2 was still forming — a subtle live-replay lookahead/repainting leak, and lifecycle scans also inspected unclosed bars.
  - *After*: Now strictly requires `candles[i]` to be **closed** (`candles[i].time + barSec <= replayTime`) with `confirmedAt = candles[i].time + barSec`, and lifecycle mitigation scans only closed bars (`src/lib/concept-engine/detectors/imbalances.ts`).
- **Lecture citation**: 2022 / 2023 ICT Mentorship (*Volume Imbalance*).

---

## 11. Liquidity Void + 50% Equilibrium — FAIL (fixed)

- **Mentor rule**: A rapid one-sided expansion run (large impulsive range with consecutive same-direction displacement bodies and minimal overlap) that leaves a pocket price tends to rebalance. Equilibrium is the **50% midpoint of the candle bodies** (open-to-close span of the void run), not the outer wicks.
- **Counts when**: The expansion candles have **closed** and meet the displacement body-to-range expansion criteria without overlapping consolidation.
- **Does NOT count when**: Price is chopping/overlapping, or the final candle of the void has not yet closed.
- **Result**: **FAIL (fixed)**
  - *Before*: Same zero-lookahead bug as Volume Imbalance — emitted on the opening timestamp of the last candle before that candle closed, and lifecycle scan could inspect an unclosed bar.
  - *After*: Enforced strict bar-close confirmation (`isClosed(i)`, `confirmedAt = candles[i].time + barSec`) and closed-bar-only lifecycle checks (`src/lib/concept-engine/detectors/imbalances.ts`). Verified in golden fixtures and Safari (`15M Void` on `Thu Dec 3`).
- **Lecture citation**: 2016 ICT Core Content — Month 04, Lecture 04 (*Liquidity Voids*, `[10:09–10:29]`).

---

## 12. Liquidity Pools (EQH / EQL / PDH / PDL / PWH / PWL) — PASS

- **Mentor rule**: Resting buy-side liquidity (BSL) sits above equal highs (`EQH`), previous day high (`PDH`), previous week high (`PWH`), and clean swing highs. Resting sell-side liquidity (SSL) sits below equal lows (`EQL`), previous day low (`PDL`), previous week low (`PWL`), and clean swing lows. A pool is marked swept once a wick trades through it.
- **Counts when**: Confirmed fractal swing highs/lows cluster within the tight equal-high/low tolerance, or completed prior-day / prior-week extremes exist before the current session.
- **Does NOT count when**: A swing is unconfirmed (right-side bar not yet closed), or highs/lows are too far apart to read as equal.
- **Result**: **PASS** — `EQH`, `EQL`, `PDH`, `PDL`, `PWH`, `PWL` detection, sweep marking, and strict zero-lookahead verified in tests and Safari (`1D EQH`, `1D EQL`, `PDL`, `1H EQH`, `15M EQH`, `5M EQH`, `15M EQL`).
- **Lecture citation**: 2016 ICT Core Content — Month 01 & Month 03 (*Liquidity Pools, Stops & Previous Day/Week Highs and Lows*).

---

## 13. Displacement — PASS

- **Mentor rule**: An energetic, institutional-looking move characterized by an unusually large candle body (strong body-to-range ratio and expanded size relative to recent average range), typically leaving an FVG behind.
- **Counts when**: A closed candle's body significantly exceeds recent average body size and occupies a dominant share of its total wick-to-wick range.
- **Does NOT count when**: Small doji/spinning-top candles, long-wick indecision bars, or tiny low-range drifts.
- **Result**: **PASS** — Verified in golden fixtures and now properly enforced as a prerequisite for Order Blocks, `1m`/`5m` Breakers, Mitigation Blocks, and `1m`/`5m` MSS markers.
- **Lecture citation**: 2022 ICT Mentorship (*Displacement & Institutional Sponsorship*).

---

## 14. Market Structure Shift (MSS) — PASS

- **Mentor rule**: A decisive break of a confirmed short-term swing high (bullish MSS) or swing low (bearish MSS) via a **candle body close** beyond the swing, signaling a change in short-term order flow (backed by displacement on lower timeframes so 1m chop does not ping-pong).
- **Counts when**: A closed candle's body closes beyond a confirmed opposing swing extreme (and on `1m`/`5m`, with displacement).
- **Does NOT count when**: Price only wicks past the swing and closes back inside (that is a liquidity sweep / turtle soup, not an MSS).
- **Result**: **PASS** — Body-close vs. wick-sweep separation verified in golden fixtures and Safari (`15M MSS ↑`, `15M MSS ↓`, `4H MSS ↑`, `1H MSS ↓`). Also cleaned up a redundant comparison in `swings.ts`.
- **Lecture citation**: 2016 ICT Core Content — Month 03; 2022 ICT Mentorship (*Market Structure Shift*).

---

## 15. Dealing Range & Optimal Trade Entry (OTE) — PASS

- **Mentor rule**: A Dealing Range spans from a confirmed major swing low to swing high (or high to low). Above 50% is **Premium** (look for shorts); below 50% is **Discount** (look for longs). **OTE** is the `62%–79%` retracement pocket (`70.5%` sweet spot) inside Discount (for longs) or Premium (for shorts).
- **Counts when**: Both anchor swings are confirmed and closed, defining the exact 0%, 50% Equilibrium, 62%, 70.5%, 79%, and 100% levels.
- **Does NOT count when**: Anchor swings are not yet confirmed or range is zero.
- **Result**: **PASS** — Exact 50% equilibrium and 62% / 70.5% / 79% OTE math verified in golden fixtures.
- **Lecture citation**: 2016 ICT Core Content — Month 01 & Month 03 (*Premium vs. Discount & Optimal Trade Entry*).

---

## 16. Session Levels & Clocks — PASS

- **Mentor rule**: Key time-and-price reference anchors in New York time (`America/New_York`, DST-aware): Midnight Open (`00:00` ET), Asia H/L, London H/L, NY Equities Open (`09:30` ET), NY Opening Range (`09:30–10:00` ET), NY AM / Lunch / PM sessions, and Previous Day RTH Close (`16:00` ET).
- **Counts when**: Clock boundaries cross in `America/New_York` time; intraday session bands appear only on intraday charts (`< 1h`) so they never clutter `1h`/`4h`/`1D`.
- **Does NOT count when**: Before the session opens (strict zero-lookahead).
- **Result**: **PASS** — Verified across DST-aware timestamps in tests and across `Dec 1–3` in Safari (`09:30 Open`, `NY OR`, `NY AM`, `London L`).
- **Lecture citation**: 2016 ICT Core Content — Month 01 & Month 08 (*Killzones, Midnight Open & NY Session*).

---

## 17. Intermarket SMT Divergence (ES vs NQ) — PASS

- **Mentor rule**: At a correlated swing high (bearish SMT) or swing low (bullish SMT) across ES (`MES`) and NQ (`MNQ`), one index sweeps the prior swing extreme while the other fails to sweep it (crack in correlation). Higher timeframes carry more weight (`1D > 4H > 1H > 15m > 5m > 1m`); aligned HTFs stack, and when HTFs conflict, the higher timeframe wins.
- **Counts when**: Both instruments print time-aligned confirmed swings where one takes the prior wick extreme and the other does not.
- **Does NOT count when**: Both instruments sweep the extreme together, neither sweeps it, or the confirming right-side bar has not yet closed.
- **Result**: **PASS** — Exact wick-to-wick alignment on both `MNQ` and `MES`, HTF weighting & conflict resolution (`1D` overrides `1H`/`4H`), and zero-lookahead verified in tests and live across all 3 Safari days.
- **Lecture citation**: 2016 ICT Core Content — Month 05 & Month 10 (*Intermarket SMT Divergence*).

---

## 18. NY 9:30 Open Checklist (Steps 1–6) — FAIL (fixed)

- **Mentor rule**:
  - **Step 1 (HTF Bias)**: Establish Daily / 4H / 1H bias from HTF structure, PD arrays, and winning HTF SMT.
  - **Step 2 (09:30 Settle Window)**: Let `09:30–09:33` ET settle; first eligible entry candle is `09:34` ET.
  - **Step 3 (`A++` HTF-Backed 1m SMT)**: A `1m` ES/NQ wick divergence at `09:34+` that aligns with both HTF bias and nearby recent HTF SMT.
  - **Step 4 (Key-Level + 1m SMT Fallback)**: If no HTF SMT backing exists, a `1m` SMT after tapping a registered key level (`FPFVG`, `PDH`/`PDL`, `NY H/L`, `RTH ORG`, Mitigation Block, `BISI`/`SIBI`) qualifies as **Grade A** — **only if it does not conflict with HTF bias or the winning HTF SMT direction**.
  - **Step 5 (Entry on Non-Sweeping Side)**: Enter on the index that did **not** sweep the extreme (showing relative strength for longs / relative weakness for shorts).
  - **Step 6 (Stop, Partials & R:R)**: Stop just beyond the nearby swing wick; target opposing liquidity with `>= 5:1` R:R (or `"Met with limited room"` with partial scaling when nearer opposing liquidity sits between `1.5R` and `5R`).
- **Counts when**: All required steps align with zero HTF conflict after `09:34` ET.
- **Does NOT count when**: During `09:30–09:33` settle, before a `1m` SMT confirms, or whenever a `1m` SMT fights the higher-timeframe direction.
- **Result**: **FAIL (fixed)**
  - *Before*: Step 3 properly rejected a `1m` SMT that conflicted with HTF direction, **but Step 4 (Key-Level Fallback) did not check HTF conflict** — so if price had tapped `RTH ORG` or another key level, Step 4 still promoted a counter-trend `1m` SMT into a **Grade A** setup.
  - *After*: Step 4 now explicitly rejects (`status: "failed"`, `"Rejected — 1m <dir> SMT conflicts with <htf> HTF direction"`) any `1m` SMT that opposes `htfBias` or the winning HTF SMT direction (`src/lib/concept-engine/ny-open-checklist.ts`). Verified in golden fixtures and observed firing live on `Wed Dec 2` (`10:40 ET`) and `Thu Dec 3` (`09:49 ET`) in Safari!
- **Lecture citation**: User's NY 9:30 Open Model synthesis; 2016 ICT Core Content — Month 02, Lectures 03 & 04 (*Risk Management, 3:1 Partials & 5:1 Benchmark*); Month 05 & 10 (*SMT*).

---

## 19. Trade Plan Management (Stop, R:R, Partials, A++ Grade) — PASS

- **Mentor rule**: Stop sits just beyond the invalidated swing wick; target is the nearest realistic opposing liquidity pool (`5R` benchmark, configurable `15R` intraday cap, `"Met with limited room"` when `1.5R <= room < 5R`); scale partials ("Pay the Trader") at intervening PD arrays; `A++` requires HTF SMT backing + alignment, while `Grade A` requires key-level tap + HTF alignment; Live Coach and Post-Trade Review compare only same-symbol plans.
- **Counts when**: Active setup produces a concrete entry, stop, target, and partial ladder on the non-sweeping symbol, and live/closed trade review matches the traded symbol.
- **Does NOT count when**: Symbol differs from the model's recommended symbol (guarded against cross-symbol comparison), or room to nearest opposing liquidity is `< 1.5R`.
- **Result**: **PASS** — Verified in golden fixtures and existing Trade Coach tests.
- **Lecture citation**: 2016 ICT Core Content — Month 02, Lectures 03 & 04 (*How To Make 10% Per Month*, *No Fear Of Losing*).
