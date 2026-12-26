# Month 1, Lesson 1 — Replay Practice Detection Rules & Real-Data Library

All Replay Practice examples are loaded directly from Edgebook's server-side market data proxy (`/api/market-data` -> London Strategic Edge vault). `LSE_API_KEY` stays strictly on the server and is never placed in client code, logs, or git. **No candles are edited, synthesized, or invented.**

---

## 1. Transcript-Grounded Rules vs. Chosen Parameters

Every stage below is anchored to the Month 1, Lesson 1 transcript (`01_ict-mentorship-core-content-month-1-elem.md`). Quantitative thresholds that the mentor describes qualitatively are explicitly marked **`[CHOSEN PARAMETER]`**.

### Stage 1 — Consolidation (Equilibrium by Candle Bodies)
- **Transcript definition** (`[17:08]–[18:08]`, `[09:04]–[09:57]`):
  - Price moves inside a clear trading range showing no willingness to move higher or lower, building orders on both sides.
  - The range is defined specifically by **candle bodies (`open`/`close`), NOT wicks**.
  - **Equilibrium** is the exact 50% midpoint of that body range: `EQ = (rangeHigh + rangeLow) / 2`.
- **Written rule**:
  - Window length: `W = 16` consecutive `15m` candles (4 hours) with no session/weekend gap `> 4 * 15m` **`[CHOSEN PARAMETER]`**.
  - `rangeHigh = max(max(open, close))` across the 16 bars; `rangeLow = min(min(open, close))`; height `R = rangeHigh - rangeLow`.
  - Tightness filter: `0.8 * medianTR30 <= R <= 3.2 * medianTR30`, where `medianTR30` is the median candle True Range over the surrounding 30+ bars (excludes dead flatlines and wide choppy trends) **`[CHOSEN PARAMETER]`**.
  - No net directional drift: `|close_last - open_first| <= 0.45 * R` **`[CHOSEN PARAMETER]`**.
  - Two-sided oscillation: at least 2 bars with body highs in the top 25% of `[rangeLow, rangeHigh]` AND at least 2 bars with body lows in the bottom 25% **`[CHOSEN PARAMETER]`**.

### Stage 2 — Manipulation (False Break / Stop Run)
- **Transcript definition** (`[15:43]–[17:01]`):
  - Price probes beyond resting liquidity just above an old high or below an old low (a stop run / false break / "turtle soup") before reversing back across the range.
- **Written rule**:
  - Occurs within `1..8` bars after consolidation ends, before price closes out the opposite side of the range **`[CHOSEN PARAMETER]`**.
  - **Bullish setup**: at least one candle wicks below `rangeLow - 0.15 * R` (and no deeper than `rangeLow - 1.6 * R`) **`[CHOSEN PARAMETER]`**. Record the lowest low as `manipExtreme`.
  - **Bearish setup**: symmetric probe above `rangeHigh + 0.15 * R` (and no higher than `rangeHigh + 1.6 * R`) **`[CHOSEN PARAMETER]`**. Record the highest high as `manipExtreme`.

### Stage 3 — Strong Move (Expansion)
- **Transcript definition** (`[10:25]–[12:30]`):
  - "Price moves quickly from a level of equilibrium" — decisive displacement out the opposite side of the consolidation, revealing institutional direction.
- **Written rule**:
  - Occurs within `1..14` bars after `manipTime` without invalidating `manipExtreme` (tolerance `0.10 * R`) **`[CHOSEN PARAMETER]`**.
  - At least one strong displacement candle body in the breakout direction with `|close - open| >= 0.45 * R` **`[CHOSEN PARAMETER]`**.
  - Candle closes decisively beyond the opposite range boundary by at least `0.85 * R` (`close > rangeHigh + 0.85 * R` for bullish; `close < rangeLow - 0.85 * R` for bearish) **`[CHOSEN PARAMETER]`**.
  - Track the swing extreme of this expansion leg as `expPeak` (extending up to 6 bars while making new highs/lows) **`[CHOSEN PARAMETER]`**.

### Stage 4 — Return to Equilibrium (Retracement)
- **Transcript definition** (`[13:01]–[15:36]`, `[17:40]–[18:08]`):
  - After impulse expansion leaves equilibrium, price retraces back inside the recently created price range to reprice equilibrium before continuing.
- **Written rule**:
  - Within `1..20` bars after `expPeakTime`, price pulls back without breaking `manipExtreme` **`[CHOSEN PARAMETER]`**.
  - Touches either:
    - Consolidation equilibrium zone (`EQ +/- 0.20 * R`), OR
    - Impulse 50% equilibrium (`impEq = (manipExtreme + expPeak) / 2`, tolerance `+/- 0.10 * R`, staying at or beyond the inner range edge) **`[CHOSEN PARAMETER]`**.

### Stage 5 — Outcome (Continuation vs. Failure)
- **Written rule** (evaluated within `1..24` bars after the equilibrium touch **`[CHOSEN PARAMETER]`**):
  - **Continued**: Price resumes in the expansion direction and clears `expPeak` by at least `0.50 * R` before breaking `manipExtreme`.
  - **Failed**: Price breaks through `manipExtreme` (plus `0.10 * R` buffer) before clearing `expPeak + 0.50 * R`.
  - **Inconclusive**: Neither threshold hit within 24 bars (discarded).

---

## 2. Real-Data Scan Coverage & Honest Availability Note

Scanned LSE `15m` candles across `2026-09-01` to `2026-12-01` (`~2,000` bars/month per active symbol):
- **`NQ.F`** (Nasdaq-100 Futures): 5,933 bars scanned -> **2 continued, 6 failed** matches.
- **`ES.F`** (S&P 500 Futures): 5,934 bars scanned -> **5 continued, 7 failed** matches.
- **`EURUSD` / `GBPUSD`**: Returned HTTP 404 on this LSE vault (spot FX tickers not served under those names; futures symbols carry full history).

Total verified matches meeting all 5 written rules: **7 continued** and **13 failed** across `NQ.F` and `ES.F` — enough to populate the full target library of **5 continued + 2 failed** real examples without inventing or editing a single candle.

---

## 3. Verified Library (5 Continued + 2 Failed)

### Continued Examples (5)

| # | Instrument | TF | Date (UTC) | Dir | Consolidation (UTC) | Body Range (`Low–High`, `EQ`) | False Break (`manipTime`, `extreme`) | Expansion Peak (`expPeak`) | Return to EQ (`retTime`, `impEq`) | Continuation (`outcomeTime`) |
|---|---|---|---|---|---|---|---|---|---|---|
| **1 (Active in Step 2)** | **NQ** (`NQ.F`) | `15m` | **2026-10-02** | Bullish | `02:00`–`05:45` | `30862.25`–`30919.00` (EQ `30890.63`) | `06:45` (`30839.25`) | `09:45` (`31035.50`) | `10:15` (`30937.38`) | `12:30` |
| 2 | **ES** (`ES.F`) | `15m` | 2026-11-24 | Bearish | `01:45`–`05:30` | `7249.75`–`7277.75` (EQ `7263.75`) | `07:00` (`7284.00`) | `10:45` (`7181.50`) | `14:45` (`7232.75`) | `15:30` |
| 3 | **ES** (`ES.F`) | `15m` | 2026-10-22 | Bearish | `08:15`–`12:00` | `7711.25`–`7726.75` (EQ `7719.00`) | `14:00` (`7742.50`) | `14:30` (`7685.75`) | `15:15` (`7714.13`) | `19:00` |
| 4 | **ES** (`ES.F`) | `15m` | 2026-10-02 | Bullish | `02:45`–`06:30` | `7739.50`–`7749.50` (EQ `7744.50`) | `06:45` (`7737.00`) | `09:00` (`7765.75`) | `10:00` (`7751.38`) | `12:30` |
| 5 | **NQ** (`NQ.F`) | `15m` | 2026-10-20 | Bullish | `09:00`–`12:45` | `29491.00`–`29629.25` (EQ `29560.13`) | `13:45` (`29392.00`) | `14:30` (`29903.50`) | `19:15` (`29647.75`) | `22:00` |

### Failed Examples (2)

| # | Instrument | TF | Date (UTC) | Dir | Consolidation (UTC) | Body Range (`Low–High`, `EQ`) | False Break (`manipTime`, `extreme`) | Expansion Peak (`expPeak`) | Return to EQ (`retTime`) | Failure (`outcomeTime`) |
|---|---|---|---|---|---|---|---|---|---|---|
| 6 | **ES** (`ES.F`) | `15m` | 2026-09-22 | Bearish | `00:00`–`03:45` | `7833.00`–`7838.00` (EQ `7835.50`) | `05:45` (`7839.75`) | `08:30` (`7810.50`) | `08:45` (Cons EQ) | `09:45` (broke `7839.75`) |
| 7 | **NQ** (`NQ.F`) | `15m` | 2026-11-03/04 | Bearish | `16:45`–`20:30` | `28261.50`–`28418.25` (EQ `28339.88`) | `23:30` (`28512.00`) | `03:00` (`27616.00`) | `05:00` (`28064.00`) | `10:00` (broke `28512.00`) |

---

## 4. Guided Replay Checkpoints (Active Example #1: `NQ`, `15m`, `2026-10-02`)

- **Replay Start (future hidden)**: `2026-10-02T01:45:00Z` (just before consolidation begins, with prior overnight context already visible from `2026-10-01T14:00:00Z`).
- **Pause 1 — Mark the Consolidation Range** (auto-pauses at `2026-10-02T05:45:00Z`):
  - Student clicks the chart (or selects the range high/low band) to mark the **candle-body range** (`30862.25`–`30919.00`).
  - Reveal draws the blue Consolidation body rails + dashed Equilibrium line (`30890.63`).
- **Pause 2 — Mark the False Break** (auto-pauses at `2026-10-02T07:15:00Z`, right after the London stop-run candle reclaims the range):
  - Student clicks where stops were swept below the range (`30839.25` at `06:45 UTC`).
  - Reveal draws the red Reversal / Stop Run marker at `30839.25`.
- **Pause 3 — Mark Equilibrium for the Return** (auto-pauses at `2026-10-02T10:00:00Z`, right after the `31035.50` expansion peak):
  - Student clicks the equilibrium zone where they expect price to retrace (`30890.63`–`30937.38`).
  - Reveal draws the gold Retracement / Equilibrium target band, then lets the student play through to `12:30 UTC` to watch the real continuation past `31035.50`.
