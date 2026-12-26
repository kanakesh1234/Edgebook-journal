# Month 1, Lesson 1 — Concept Detection Rules (`concept-rules.md`)

All candidates are scanned from **real, strictly closed candles** served by Edgebook's LSE market-data API (`1d`, `4h`, `1h`; cutoff `2026-12-25T00:00:00Z`). `LSE_API_KEY` stays strictly on the server and is never written to client code, logs, or git. **No candle is ever edited or invented.**

> Note: Numeric thresholds below are **tunable starting filters**, not rigid ICT rules. `ATR` always means **ATR14 computed strictly before the pattern begins** (`bars [i-14 .. i-1]`).

---

## 1. Consolidation (Coupled Tool: Equilibrium)
- **Lesson 1 Transcript** (`[17:08]–[18:08]`, `[09:04]–[09:57]`): Clear trading range showing no willingness to move higher or lower, building orders on both sides. Defined by **candle bodies (`open`/`close`), not wicks**. **Equilibrium** = exact 50% midpoint of the body range.
- **Starting Code Rule** (`scripts/scan-m1l1-concepts.mjs`):
  - Window length: `W ∈ [15, 60]` closed candles (scanned at `20, 28, 38, 50` bars).
  - Body bounds: `rangeHigh = max(max(open, close))`, `rangeLow = min(min(open, close))`, `height = rangeHigh - rangeLow`.
  - Height filter: `0.85 * ATR14 <= height <= 4.0 * ATR14`.
  - Touches: top 18% of box touched `>= 2` distinct times (separated by `>= 3` bars) AND bottom 18% touched `>= 2` distinct times.
  - Start-to-end drift: `|close_end - open_start| <= 0.30 * height`.
  - Wick cleanliness guard: excess wick distance outside the body box `<= 0.85 * height`.
  - `equilibrium = (rangeHigh + rangeLow) / 2`.
- **Cleanliness Score (0–100)**: `35*(low drift) + 25*(extra touches) + 25*(tight wicks) + 15*(ideal 1.3–3.0 ATR height)`.

---

## 2. Expansion (Coupled Tool: Order Block)
- **Lesson 1 Transcript** (`[10:25]–[12:30]`): Price moves quickly away from Equilibrium, revealing institutional direction. Coupled with the **Order Block** (last opposing-close candle right before the impulse near equilibrium).
- **Starting Code Rule**:
  - Follows a valid Consolidation box within `1..3` candles.
  - **Break**: A candle **closes outside** the consolidation body range (`close > rangeHigh + 0.08*height` for bullish; symmetric for bearish).
  - **Travel**: Within `<= 5` candles from the break bar, price travels `>= 1.0 * height` beyond the broken boundary.
  - **Mostly large bodies**: At least `60%` of the expansion candles close in the breakout direction AND `>= 2` bars have body `>= 55%` of their full high-low range and `>= 0.50 * ATR14`.
  - Coupled Order Block: last opposing-close candle within `1..4` bars prior to the break.
- **Cleanliness Score (0–100)**: `35*(travel / 2.2H) + 30*(avg body ratio) + 20*(large-body count) + 15*(base consolidation quality)`.

---

## 3. Retracement (Coupled Tool: Fair Value Gap / Order Block / 50%)
- **Lesson 1 Transcript** (`[13:01]–[15:36]`): After an expansion, price returns inside the recently created range to reprice skipped pockets (**Fair Value Gap / Liquidity Void**), the **Order Block**, or **50% equilibrium** of the move.
- **Starting Code Rule**:
  - Immediately follows a verified **Expansion** move (`moveOriginPrice` -> `expPeakPrice`).
  - Within `1..18` candles after `expPeak`, price returns to touch:
    1. A 3-candle **FVG** inside the expansion leg, OR
    2. The expansion's **Order Block**, OR
    3. The **50% midpoint** `(moveOriginPrice + expPeakPrice) / 2`,
  - **Invalidation guard**: Price must NOT close beyond `moveOriginPrice` before reaching the level.
  - **Outcome tag**: Evaluated over the next 14 bars — `continued` (breaks beyond `expPeakPrice`), `failed` (closes beyond `moveOriginPrice`), or `held`. Failed setups are kept and clearly tagged so beginners learn both outcomes.
- **Cleanliness Score (0–100)**: `30*(FVG > OB > 50%) + 30*(clean continuation or clear failure) + 20*(2–10 bar orderly pullback) + 20*(expansion quality)`.

---

## 4. Reversal (Coupled Tool: Liquidity Pool / Stop Run)
- **Lesson 1 Transcript** (`[15:43]–[17:01]`): Price runs resting stops just above an old high or below an old low (Stop Run / Turtle Soup), then snaps in the opposite direction.
- **Starting Code Rule**:
  - Identifies clear 5-bar fractal swing highs and swing lows (`>= 5` lower highs / higher lows on each side).
  - **Sweep + Close Back**: Price sweeps beyond an untouched prior swing high/low (`8..45` bars old) by `0.08–1.60 * ATR14` and **closes back** inside that level within `1–2` bars.
  - **Opposite Move + Swing Break**: Within `1..16` bars after the sweep (without breaking past the sweep extreme), price travels `>= 2.0 * ATR14` in the opposite direction AND **closes beyond the last opposite swing**.
- **Cleanliness Score (0–100)**: `35*(moveAtr / 4) + 25*(single-bar close-back) + 20*(swing age) + 20*(fast break <= 8 bars)`.

---

## 5. Visual Verification Audit (Batch 1 — 40 Candidates Shortlisted)

Scanned 13 LSE instruments (`SP500.F`, `NASDAQ100.F`, `MICRONASDAQ100.F`, `GOLD.F`, `SILVER.F`, `EUR/USD`, `GBP/USD`, `USD/JPY`, `AUD/USD`, `XAU/USD`, `WTICO/USD`, `XAG/USD`, `BTC/USD`) across `1d`, `4h`, and `1h` closed candles:
- Raw matches: **1,492** Consolidation, **82** Expansion, **34** Retracement, **277** Reversal.
- Rendered the top 14 candidates per concept (56 charts) to visual verification grids and inspected every chart by eye before populating `/practice/review`:
  - **Rejected correlated duplicates** (same move on `GOLD.F` vs `XAU/USD`, `SILVER.F` vs `XAG/USD`, `NASDAQ100.F` vs `MICRONASDAQ100.F`).
  - **Rejected visually messy charts**: U-shaped or downward-sloping consolidation boxes (`EUR/USD 1h 2026-10-12`, `SP500.F 4h 2026-09-18`), immediate V-rebound expansion (`SILVER.F 1h 2026-12-04`), shallow/choppy retracements (`USD/JPY 1h 2026-11-03`, `NASDAQ100.F 1h 2026-08-13`), and choppy reversal follow-through (`BTC/USD 1h 2026-07-20`).
- **Result**: **10 visually verified candidates per concept (40 total)** loaded into `/practice/review` for your Approve / Reject pass before tuning rules and scaling to 20+ approved examples per concept.
