# ICT Concept Catalog — Edgebook Teaching Engine

This catalog documents every ICT concept extracted from all 14 mentor course folders (124 lecture `.md` files) in `/Users/nandigamkanakeswararao/Pictures/AI-Learning-Environment/courses/`, organized by category. Every rule is grounded strictly in the mentor notes. Concepts requested in the project brief that were **absent or ambiguous** across all 124 files are explicitly flagged with `[NEEDS USER DEFINITION — see OPEN_QUESTIONS.md]` — no definitions have been invented.

---

## 1. Market Structure, Dealing Ranges & Displacement

### 1.1 Swing High / Swing Low (Larry Williams Hierarchy)
- **Source**: Month 1 L2, Month 2 L2, Month 5 L4–L5 (`2016/month-01`, `2016/month-02`, `2017/month-05`).
- **Definition**: Three-tier fractal swing taxonomy governing market structure and liquidity.
- **Chart Identification**:
  - **Short-Term High (STH)**: 3-candle pattern where the middle candle's high is higher than both the left and right candles' highs. Confirmed on close of candle 3 (or 4th confirmation candle per Month 2).
  - **Short-Term Low (STL)**: Middle candle's low is lower than both adjacent candles' lows.
  - **Intermediate-Term High (ITH)**: An STH flanked by a lower STH to its left and a lower STH to its right. (Also formed automatically when an STH rebalances a higher-timeframe FVG/OB.)
  - **Intermediate-Term Low (ITL)**: An STL flanked by a higher STL to its left and a higher STL to its right.
  - **Long-Term High / Low (LTH / LTL)**: An ITH flanked by lower ITHs (or ITL flanked by higher ITLs).
- **Timeframes**: All (Monthly down to 1m).
- **Bias / Entry Role**: Defines external liquidity, trend structure, and Market Structure Shifts (MSS). Breaking an ITH/ITL signals a higher-order structural shift than breaking an STH/STL.

### 1.2 Institutional Swing Points (Only 2 Types)
- **Source**: Month 5 L5.
- **Definition**: The only two valid institutional reversal swing structures.
- **Chart Identification**:
  1. **Breaker Swing Point (Stop Run)**: Price sweeps beyond an old high/low (raiding liquidity) and aggressively reverses, breaking the intervening swing.
  2. **Failure Swing**: Price fails to reach/sweep an old high/low and breaks the intervening swing (forms a Mitigation Block).
- **Timeframes**: 15m, 1H, 4H, Daily, Weekly.
- **Bias / Entry Role**: Primary structural trigger for reversals and entries.

### 1.3 Dealing Range, Equilibrium, Premium & Discount
- **Source**: Core SMC Lecture, Month 2, Month 4 L2, Month 5 L6–L8.
- **Definition**: The active price range `[Low, High]` established between an institutional swing low and swing high (after liquidity sweep + displacement).
- **Chart Identification**:
  - Draw Fib from Dealing Range Low (`0.0`) to High (`1.0`).
  - **Equilibrium (EQ)**: Exact `50%` midpoint.
  - **Premium**: Above `50%` (`0.50–1.00`) — institutional selling zone.
  - **Discount**: Below `50%` (`0.00–0.50`) — institutional buying zone.
  - **Optimal Trade Entry (OTE)**: `62%` to `79%` retracement, with sweet spot at `70.5%` (Month 2 L2, Month 12).
  - **PD Fibonacci Expansion**: `0.0, 0.20, 0.30, 0.50, 0.80, 0.90, 1.0` (Month 6).
- **Timeframes**: All (Weekly/Daily for macro bias, 4H/1H/15m for intraday).
- **Bias / Entry Role**: Filters buys to Discount and sells to Premium; governs the 7-tier PD Array Matrix.

### 1.4 Displacement Candles
- **Source**: Month 1 L1–L2, Month 4 L3, Month 4 L10, Month 4 L12.
- **Definition**: Energetic, one-sided institutional price expansion characterized by large candle bodies (typically 2–3x the body size of the preceding opposing candle/order block) that break market structure and leave behind Fair Value Gaps or Liquidity Voids.
- **Chart Identification**: Wide-bodied candle(s) closing decisively beyond a prior swing high/low with minimal overlapping wicks and an FVG left in the wake.
- **Timeframes**: All (1m–Monthly).
- **Bias / Entry Role**: Validates Order Blocks, Breakers, Mitigation Blocks, and confirms true Market Structure Shifts vs. weak retail stop hunts.

### 1.5 Four Market Conditions & IPDA State Grammar
- **Source**: Month 1 L1–L4.
- **Definition**: Market moves strictly between 4 states, each paired with 1 primary tool:
  1. **Consolidation** → Equilibrium (candle bodies)
  2. **Expansion** → Order Blocks
  3. **Retracement** → Fair Value Gaps & Liquidity Voids
  4. **Reversal** → Liquidity Pools / Stop Runs
- **State Grammar**: Consolidation can only transition to Expansion. Expansion transitions to Retracement, Reversal, or Consolidation. Never expect Reversal directly from Consolidation without an Expansion/stop-run leg.
- **Timeframes**: All.
- **Bias / Entry Role**: Prevents applying the wrong PD array to the wrong market phase.

### 1.6 Candle Bodies vs. Wicks
- **Source**: Core SMC Lecture, Month 3 L4, Month 6 L5.
- **Definition**: "Bodies tell the story; wicks do the damage."
- **Chart Identification**: Institutional respect/invalidation is judged primarily by candle **body closes** (open/close), while wicks execute stop raids and test Consequent Encroachment (`50%` of wick).
- **Timeframes**: All.
- **Bias / Entry Role**: Prevents premature invalidation when a wick spikes through a level but the body closes inside.

---

## 2. Liquidity Concepts

### 2.1 Buy-Side Liquidity (BSL) & Sell-Side Liquidity (SSL)
- **Source**: Month 1, Month 2, Month 4 L11, Month 5 L1–L3.
- **Definition**: Resting pools of buy stops above old highs (BSL) and sell stops below old lows (SSL). Institutional algorithms engineer price to these pools to pair large orders.
- **Chart Identification**: Any intact old swing high (BSL) or swing low (SSL), especially clean highs/lows, session highs/lows, and PDH/PDL/PWH/PWL.
- **Timeframes**: All (1m–Monthly).
- **Bias / Entry Role**: Defines External Range Liquidity (ERL) targets and stop-run reversal zones (Turtle Soup).

### 2.2 Equal Highs (EQH) & Equal Lows (EQL) ("Clean Highs/Lows")
- **Source**: Month 2, Month 4 L11.
- **Definition**: Two or more swing highs (or lows) clustering at nearly the same price level, creating concentrated retail stop pools ("double tops/bottoms").
- **Chart Identification**: Multiple STHs/STLs within a tight price tolerance where retail traders place breakout/stop orders just beyond the level.
- **Timeframes**: 1m–Weekly.
- **Bias / Entry Role**: High-probability magnetic draw on liquidity; engineered to be swept.

### 2.3 External Range Liquidity (ERL) vs. Internal Range Liquidity (IRL)
- **Source**: Month 4 L2, Month 5.
- **Definition**:
  - **ERL**: Old highs (BSL) and old lows (SSL) at the boundaries of the current dealing range.
  - **IRL**: Fair Value Gaps, Order Blocks, and short-term swings *inside* the dealing range.
- **Core Delivery Law**: Price cycles continuously from **ERL → IRL → ERL**. Enter on IRL (or ERL sweep), exit at opposing ERL. Note MTF relativity: 15m ERL can sit inside 4H IRL.
- **Timeframes**: All.
- **Bias / Entry Role**: Master framework for trade entry vs. target selection.

### 2.4 Low Resistance Liquidity Run (LRLR) vs. High Resistance Liquidity Run (HRLR)
- **Source**: Month 2, Month 7.
- **Definition**:
  - **LRLR**: Path toward liquidity containing clean, unmitigated swings and open space (price moves effortlessly through stops).
  - **HRLR**: Path obstructed by multiple overlapping swing points, opposing PD arrays, or choppy consolidation.
- **Timeframes**: 15m–Daily.
- **Bias / Entry Role**: Trade LRLR legs; avoid or take quick partials into HRLR.

### 2.5 Key Session & Reference Highs / Lows
- **Source**: Month 4 L11, Month 7, Month 8, Month 9, Month 10 L10–L14.
- **Chart Identification**:
  - **Previous Day High / Low (PDH / PDL)**: High and low of the prior trading day.
  - **Previous Week High / Low (PWH / PWL)**: High and low of the prior trading week.
  - **Session Highs / Lows**: Asia (`20:00–00:00` ET), London (`02:00–05:00` ET), New York AM (`09:30–12:00` ET for indices / `07:00–10:00` ET for FX), New York PM (`13:00–16:00` ET).
  - **New York High / Low (NYH / NYL)**: High and low of the NY session (confirm exact AM vs full RTH window in `OPEN_QUESTIONS.md`).
  - **Midnight NY Open (`00:00` ET)**, **0:00 GMT Open**, **Sunday Weekly Open**, **Monday `00:00` NY Open**: Reference opening price filters (buy below Midnight Open in bullish Power Three; sell above in bearish).
- **Bias / Entry Role**: Primary intraday ERL pools and Power Three manipulation filters.

### 2.6 RTH Opening Range Gap (ORG) & Index Opening Range
- **Source**: Core SMC Lecture (`[55:57–57:04]`), Month 10 L10, Confirmed User Rule.
- **Chart Identification**:
  - **RTH ORG Gap**: Gap between prior trading day's `16:00` ET RTH close and today's `09:30` ET RTH open, with its `50%` Consequent Encroachment (CE) drawn.
  - **Index Opening Range** (M10 L10): `09:30–10:30` AM NY (peak institutional volume `09:30–10:00` AM).
- **Bias / Entry Role**: High-priority intraday manipulation/rebalancing magnet.

### 2.7 Previous Day Closing Price (PDC)
- **Source**: Confirmed User Rule.
- **Chart Identification**: Prior trading day's `16:00` ET RTH cash close.
- **Bias / Entry Role**: Anchor level for RTH ORG Gap and NY open mean-reversion.

---

## 3. PD Arrays (Premium / Discount Arrays)

### 3.1 The 7-Tier HTF PD Array Matrix
- **Source**: Month 5 L6–L8, Month 6.
- **Definition**: Canonical outward hierarchy from `50%` Equilibrium toward the Dealing Range extreme (`100%` Premium or `0%` Discount):
  1. **Mitigation Block**
  2. **Breaker Block** *(strictly takes precedence over all deeper arrays when present)*
  3. **Liquidity Void**
  4. **Fair Value Gap (FVG)**
  5. **Order Block**
  6. **Rejection Block**
  7. **Old High / Old Low (BSL / SSL)**
- **Timeframes**: Monthly, Weekly, Daily, 4H, 1H, 15m.
- **Bias / Entry Role**: Determines which array price will reach first and where to place stops/targets.

### 3.2 Order Block (OB)
- **Source**: Month 3 L4, Month 4 L3, Month 5 L15, Month 6 L5.
- **Definition**: A change in the state of delivery where smart money accumulates/distributes before an energetic expansion leg.
- **Chart Identification**:
  - **Bullish OB**: Last down-close candle (or consecutive down-close candles blended as one unit) immediately preceding a bullish displacement leg that breaks market structure (body-to-body or closing above the OB high).
  - **Bearish OB**: Last up-close candle (or consecutive up-close candles blended) immediately preceding a bearish displacement leg breaking structure downward.
  - **Mean Threshold (MT)**: Exact `50%` midpoint of the OB **body** (open-to-close, excluding wicks). In strong trends, candle bodies must not close beyond MT.
  - **Validation**: Confirmed only after price displaces away (typically 2–3x body size) and breaks structure.
  - **Nuance**: See `OPEN_QUESTIONS.md #8` regarding minor discrepancies across M3/M4/M5/M6 (encapsulated tiny body rule, double-traded wick rule, lowest down candle vs last down candle).
- **Timeframes**: Daily, 4H, 1H, 15m (and 5m/1m fractal).
- **Bias / Entry Role**: Primary expansion entry array (Limit order at OB open/body, stop beyond OB low/high or body depending on volatility).

### 3.3 Fair Value Gap (FVG) — BISI & SIBI (Including Weekly / HTF FVGs)
- **Source**: Core SMC Lecture, Month 4 L12, Month 5.
- **Definition**: A 3-candle price imbalance where only one side of the market (buy-side or sell-side) was offered. Appears as a Liquidity Void on lower timeframes.
- **Chart Identification**:
  - **Bullish FVG (BISI — Buyside Imbalance Sellside Inefficiency)**: `Candle[i-2].high < Candle[i].low`. Zone = `[Candle[i-2].high, Candle[i].low]`.
  - **Bearish FVG (SIBI — Sellside Imbalance Buyside Inefficiency)**: `Candle[i-2].low > Candle[i].high`. Zone = `[Candle[i].high, Candle[i-2].low]`.
  - **Consequent Encroachment (CE)**: Exact `50%` midpoint of the FVG. Bodies must respect CE for continued trend validity.
  - **Inversion FVG (IFVG)**: When a BISI is closed completely through downward (or SIBI upward), it flips polarity and acts as opposing support/resistance (Core SMC Lecture).
- **Timeframes**: Weekly, Daily, 4H, 1H, 15m, 5m, 1m.
- **Bias / Entry Role**: Primary retracement entry array and magnetic draw on IRL. See `OPEN_QUESTIONS.md #9` for mitigation/invalidation rule confirmation.

### 3.4 First Presented FVG (FPFVG) & Reflected FPFVG
- **Source**: Confirmed User Rule.
- **Chart Identification (FPFVG)**:
  - The **first Fair Value Gap** (`BISI` or `SIBI`) that forms on the `1m` chart **after the `09:30` ET open**.
  - **Qualification Rule**: Valid only if the displacement candle creating it took nearby `1m` liquidity (any nearby `1m` swing high/low or equal highs/lows). If no liquidity was taken, mark it **`unqualified`**, draw it faded, and exclude it from key-level model triggers.
  - **Carry-Forward & Inversion**: Stays active on the chart until a candle **body closes** through the distal edge, at which point it flips to an **`IFVG`**, labeled with its trading-day age (e.g., `"Mon FPFVG, 3d old"`).
- **Reflected FPFVG**: Absent from all 124 mentor `.md` files — flagged as undefined and skipped until defined.

### 3.5 Suspension Block (Daily-Only, Tier 2)
- **Source**: Confirmed User Rule (Daily-only correction).
- **Definition**: A **Daily (`1D`)** candle (or 1–2 day cluster) sitting **suspended between two voids** — a price gap/volume imbalance/liquidity void below it **AND** a price gap/void above it. Never detected on intraday timeframes (`1m`/`5m`/`15m`/`1h`/`4h`).
- **Chart Identification**: Detected strictly on `1D` only after the completing Daily candle closes (zero lookahead), and projected/carried forward onto lower timeframes with a dynamic age label (e.g., `"Daily Suspension Block, 3d old"`). Draw the Daily candle's range as a box connected to the voids above and below.
- **Reactions & Invalidation**: Log reactions on later returns at its **high**, **low**, and **`50%` midpoint** (including intraday `1m` taps on carried-forward levels). Invalidated only when a completed **Daily** candle body closes fully through the block.

### 3.6 BISI / SIBI (Formerly dictated as "BC / CB")
- **Source**: Core SMC Lecture, Confirmed User Rule.
- **Note**: `"BC / CB"` was a speech-to-text transcription of **`BISI`** (Buyside Imbalance Sellside Inefficiency — bullish FVG) and **`SIBI`** (Sellside Imbalance Buyside Inefficiency — bearish FVG). Standardized to `BISI` / `SIBI` everywhere.

### 3.7 Breaker Block
- **Source**: Month 4 L5, Month 5 L5–L7, Month 12.
- **Definition**: A failed Order Block formed after a stop run (liquidity sweep) followed by an energetic Market Structure Shift.
- **Chart Identification**:
  - **Bullish Breaker**: Price makes a Swing High → drops to sweep an old Swing Low (stop run) → rallies aggressively to break above the intervening Swing High. The **last up-close candle(s)** at that broken intervening Swing High becomes the Bullish Breaker.
  - **Bearish Breaker**: Price makes a Swing Low → rallies to sweep an old Swing High (stop run) → drops aggressively to break below the intervening Swing Low. The **last down-close candle(s)** at that broken intervening Swing Low becomes the Bearish Breaker.
- **Timeframes**: 1m–Monthly.
- **Bias / Entry Role**: **Highest precedence PD array** — supersedes deeper OBs/FVGs. Also the primary missed-entry & pyramiding pattern (Month 12).

### 3.8 Mitigation Block
- **Source**: Month 4 L4, Month 5 L5–L7.
- **Definition**: A failed Order Block formed on a **Failure Swing** (M or W structure where price does *not* sweep the prior extreme) followed by an MSS.
- **Chart Identification**:
  - **Bullish Mitigation Block**: Swing High → Higher Low (fails to sweep prior low) → aggressive break above Swing High. The last down-close candle(s) in the failure leg / broken swing becomes the Bullish Mitigation Block.
  - **Bearish Mitigation Block**: Swing Low → Lower High (fails to sweep prior high) → aggressive break below Swing Low. Last up-close candle(s) at the failure swing becomes the Bearish Mitigation Block.
  - **Invalidation**: Body must not close through the Mitigation Block on retest.
- **Timeframes**: 5m–Weekly.
- **Bias / Entry Role**: First array checked from Equilibrium in the 7-tier matrix; marks where trapped institutional orders are mitigated at breakeven before expansion.

### 3.9 Rejection Block
- **Source**: Month 4 L6, Month 5 L7.
- **Definition**: Long-wicked swing highs/lows where price raids stops past the candle **bodies** without necessarily taking out the extreme wick tip.
- **Chart Identification**:
  - **Bearish Rejection Block**: At a swing high with long upper wicks, zone spans from the **highest candle body (open/close)** to the **wick high**.
  - **Bullish Rejection Block**: At a swing low with long lower wicks, zone spans from the **lowest candle body (open/close)** to the **wick low**.
- **Timeframes**: 15m–Monthly.
- **Bias / Entry Role**: Tier 6 PD array; warns that price may reverse right above/below bodies before touching the extreme wick.

### 3.10 Reclaimed Order Block
- **Source**: Month 4 L7.
- **Definition**: An opposing Order Block on the left side of a Market Maker Buy/Sell Model curve (used for hedging during accumulation/distribution with minor displacement) that is later **reclaimed** as support/resistance on the right side of the curve.
- **Timeframes**: 15m, 1H, 4H, Daily.
- **Bias / Entry Role**: High-probability continuation entry along the second half of an MMBM/MMSM curve.

### 3.11 Propulsion Block
- **Source**: Month 4 L8.
- **Definition**: A candle (or small OB) that dips into a prior valid Order Block and launches price strongly away, becoming an ultra-sensitive continuation block.
- **Chart Identification**: Down-close candle trading into an established Bullish OB (or up-close into Bearish OB), followed by immediate displacement.
- **Invalidation**: **Must never violate its Mean Threshold (50% of body)**.
- **Timeframes**: 15m, 1H, 4H, Daily.
- **Bias / Entry Role**: Precision continuation entry with tight invalidation.

### 3.12 Vacuum Block
- **Source**: Month 4 L9.
- **Definition**: A sudden price gap with zero execution (caused by high-impact news, market open, or volatility shock) leaving an empty price range between prior close and next open.
- **Chart Identification**: True gap between `Candle[i-1].high < Candle[i].low` (or `Candle[i-1].low > Candle[i].high`) across a volatility/session event.
- **Behavior**: Either fills completely, or fills partially to an internal OB/CE leaving a **Breakaway Gap**.
- **Timeframes**: 1m–Daily.
- **Bias / Entry Role**: Magnetic fill target or partial-fill reversal zone.

### 3.13 Liquidity Void & Volume Imbalance
- **Source**: Core SMC Lecture, Month 4 L10.
- **Chart Identification**:
  - **Liquidity Void**: Wide, rapid one-sided displacement candle(s) with little opposing trade; measured body-to-body with a `50%` equilibrium/MT. Balanced once price trades back through both sides.
  - **Volume Imbalance**: Gap strictly between consecutive candle **bodies** (`max(open,close)[i-1] < min(open,close)[i]` or vice versa) even when wicks overlap.
- **Timeframes**: All.
- **Bias / Entry Role**: Tier 3 PD array; attracts price to rebalance inefficiency.

### 3.14 Consequent Encroachment (CE)
- **Source**: Core SMC Lecture.
- **Definition**: The exact `50%` midpoint of an inefficiency (FVG, SIBI/BISI, Vacuum Block, ORG Gap) or a long institutional wick.
- **Chart Identification**: `(zone.high + zone.low) / 2`.
- **Bias / Entry Role**: Precision reaction line; candle bodies closing strictly on the right side of CE confirm institutional respect.

---

## 4. Intermarket Analysis & SMT Divergence

### 4.1 Smart Money Technique (SMT) Divergence — ES vs. NQ (and YM)
- **Source**: Month 4 L1, Month 10 L10–L14.
- **Definition**: Divergence at a swing high or low between correlated index futures (`ES`/`MES`, `NQ`/`MNQ`, `YM`), revealing institutional accumulation or distribution.
- **Chart Identification**:
  - **Bullish SMT**: Asset A makes a **Lower Low** (sweeping SSL) while correlated Asset B fails to break its corresponding low (makes a **Higher Low**). Drawn as a diverging slope line connecting the two lows on each chart.
  - **Bearish SMT**: Asset A makes a **Higher High** (sweeping BSL) while correlated Asset B fails to break its corresponding high (makes a **Lower High**).
  - **Mentor Rule (M10 L11)**: SMT must be **"obvious or absent"** — do not squint to force micro-divergences.
  - **Scheduled Index Windows (M10 L11–L12)**: AM Index SMT (`05:00–09:30` NY) and PM Index SMT (`12:00–15:00` NY).
- **Multi-Timeframe Weighted SMT (Confirmed User Rule + Addendum)**:
  - Valid whenever it forms (not restricted to present day), scored continuously by **Timeframe Weight** (`Daily > 4H > 1H > 15m > 5m > 1m`, stored in config) combined with **recency and price proximity**.
  - **Confluence & Conflict**: Multiple aligned HTFs stack; when HTFs conflict, the higher timeframe wins.
  - **Chart Styling**: Thicker and more opaque slope lines for higher timeframes, fainter for lower timeframes and older divergences, labeled with timeframe (e.g., `"4H SMT"`).
- **Bias / Entry Role**: Confirms manipulation/reversal. Enter on the **sentiment side that did NOT take liquidity**.

### 4.2 Interest Rate Triad SMT (ZB / ZN / ZF) & Risk-On/Risk-Off
- **Source**: Month 4 L1, Month 10 L1–L9.
- **Definition**: Divergence across 30Y (`ZB`), 10Y (`ZN`), and 5Y (`ZF`) Treasuries and the 4-asset Risk-On/Risk-Off matrix (Bonds, Dollar, Equities, Commodities).
- **Bias / Entry Role**: Macro HTF directional filter (informational context; requires bond/DXY feeds if automated later).

---

## 5. Time, Sessions, Kill Zones & IPDA Cycles

### 5.1 Index Futures Session Clocks (NQ / MNQ / ES / MES / YM)
- **Source**: Month 10 L10–L14.
- **Windows (All America/New_York)**:
  - **AM Index SMT Window**: `05:00–09:30`
  - **True Day (RTH)**: `09:30–16:00`
  - **Index Opening Range (OR)**: `09:30–10:30` (peak volume `09:30–10:00`)
  - **AM Trend Session**: `09:30–12:00` (primary hold window to `10:30–11:00`)
  - **NY Lunch Macro**: `12:00–13:00` (can span `11:00–14:00` — avoid new breakout entries)
  - **PM Trend Session**: `13:00–16:00` (`14:00` acceleration, `15:00` Bond Close triggers `15:00–16:00` opposite extreme)
  - **PM Index SMT Window**: `12:00–15:00`
- **NY 9:30 Settle Window (`9:30–9:34`)**: `[NEEDS USER DEFINITION — see OPEN_QUESTIONS.md #4]` — Absent from mentor notes; user prompt specifies waiting 3–4 minutes after 9:30 open and scanning from 9:34.

### 5.2 FX Kill Zones & Intraday Ranges (CBDR, Asian Range, Flout)
- **Source**: Month 8 L1–L6, Month 9 L1–L6, Trading Plan L4 & L7.
- **Windows (America/New_York)**:
  - **IPDA True Day (FX)**: `00:00–15:00`
  - **CBDR (Central Bank Dealers Range)**: `14:00–20:00` (bodies-only; valid `<40` pips, sweet spot `20–30`, `>50` skip London; project `1–3` SDs).
  - **Flout**: `15:00–00:00` range divided by 2 (projected in `0.5` SD increments).
  - **Asian Range**: `20:00–00:00` (`>40` pips = skip London).
  - **London Open Killzone**: `01:00–05:00` (hotspot `02:00–04:00`; Delayed Protraction vertical line at `02:00`).
  - **London Lunch**: `05:00–07:00`.
  - **NY FX Killzone**: `07:00–10:00` (`08:20` CME open).
  - **London Close Killzone**: `10:00–12:00`.
- **Discrepancy Note**: See `OPEN_QUESTIONS.md #7` to confirm defaulting Index symbols to M10 clocks and FX symbols to M8 clocks.

### 5.3 Power Three (AMD — Accumulation, Manipulation, Distribution) & Judas Swing
- **Source**: Month 2, Month 8, Month 9.
- **Definition**: Daily/session candle anatomy: Open → **Judas Swing** (false move / manipulation raiding liquidity against true bias) → **Expansion / Distribution** → Close.
- **Bias / Entry Role**: Frames why price spikes into a PD array or beyond Midnight Open / 9:30 Open before reversing.

### 5.4 IPDA Data Ranges (20 / 40 / 60 Trading Days) & Quarterly Shifts
- **Source**: Core SMC Lecture, Month 5 L1–L3, Month 7.
- **Definition**: Revolving look-back and cast-forward windows of `20` (near-term), `40` (short-term), and `60` (intermediate-term) **trading days** (excluding Sundays). Open Float liquidity cascades `20d → 40d → 60d → beyond`. Quarterly shifts occur every ~60 trading days (3–4 months).
- **Timeframes**: Daily, Weekly.
- **Bias / Entry Role**: Identifies the exact institutional lookback boundaries for HTF BSL/SSL and PD arrays.

### 5.5 Weekly Range Profiles
- **Source**: Month 7 L1–L6.
- **Definition**: 12 weekly templates (e.g., Classic Tuesday/Wednesday LOW/HOW, Thursday Reversal, Midweek Rally/Decline, Consolidation/Seek & Destroy [avoid]).
- **Key Stats**: `76%` probability the weekly high or low forms Mon–Wed; `30–50%` of weekly range completes by Wed London Close.

---

## 6. Market Maker Models & Trade Management

### 6.1 Market Maker Buy Model (MMBM) & Sell Model (MMSM)
- **Source**: Month 4 L7, Month 12 L5–L7.
- **Definition**: Full institutional price delivery curve from Original Consolidation → Sell-Side of Curve (engineered liquidity drop into HTF Discount PD array) → Smart Money Reversal (SMR with SMT + MSS) → Buy-Side of Curve (Re-Accumulation / Reclaimed OBs / FVGs) → Terminus at Original Consolidation BSL (mirror for MMSM).
- **Fractal Mutation**: Curves nest fractally (e.g., 15m MMBM inside a 4H MMSM).

### 6.2 Risk, Partials, Scaling & Abort Triggers
- **Source**: Month 3 L1–L3, Month 5 L12, Month 6 L8, Month 8 L6, Month 12 L8, Trading Plan L1–L7.
- **Rules**:
  - **Risk per trade**: `<= 2%` hard cap (`0.5%–1%` standard; halve size after drawdown until 50% recovered).
  - **Minimum R:R**: `3:1` to `5:1` for swing/day models (confirm exact target R:R for user's NY Open model in `OPEN_QUESTIONS.md #4`).
  - **Scaling / Partials (Month 12 / Trading Plan)**: Take `50%` at first logical ERL/target → move stop to breakeven (never move to BE before taking first partial or reaching `40–50%` of projected daily range); take `30%` at `127%` extension; `10–20%` at `162%`; leave `10%` runner.
  - **4 Reactionary Abort Triggers (Month 12)**: (1) Opposing HTF PD array rejects price decisively, (2) SMT flips against position, (3) Body closes through entry OB Mean Threshold / FVG CE / Breaker, (4) Time-of-day window expires without expansion.
