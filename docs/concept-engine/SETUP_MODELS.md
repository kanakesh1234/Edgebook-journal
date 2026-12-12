# ICT Setup Models — Edgebook Teaching Engine

Every complete trade model from the mentor material and the user's NY Open workflow is documented below as an actionable step-by-step flow with entry, stop, targets, partials, and invalidation. Items requiring user confirmation are flagged `[OPEN QUESTION — see OPEN_QUESTIONS.md]`.

---

## Model 1: New York 9:30 Open Model (User's Flagship Guided Flow)
- **Primary Instruments**: `NQ`/`MNQ` paired with `ES`/`MES`.
- **Timeframes**: Weekly / Daily / 4H / 1H (HTF Bias & SMT) → `1m` (Execution).
- **Status**: Core structure from user prompt; exact parameters pending `OPEN_QUESTIONS.md #1, #2, #3, #4, #5`.

### Step-by-Step Flow
1. **HTF Bias & Key Levels (Pre-09:30 NY)**:
   - Map Weekly / Daily / 4H / 1H Dealing Range, ERL (PDH/PDL, PWH/PWL, Asia/London H/L, EQH/EQL), displacement, and active PD arrays (Order Blocks, FVGs, Weekly FVG, FPFVG / Reflected FVG, RTH ORG Gap, Mitigation/Breaker/Suspension blocks).
   - Determine directional draw on liquidity (DOL).
2. **09:30 NY Open & Settle Window**:
   - At `09:30` ET, **do not enter immediately** — wait `3–4 minutes` (`09:30–09:34` ET) for opening volatility spikes to settle. `[OPEN QUESTION #4]`
3. **Path A — Grade `A++` Immediate Divergence Setup (from `09:34` ET)**:
   - Check for `1m` wick SMT divergence between `ES`/`MES` and `NQ`/`MNQ`.
   - Confirm that the `1m` divergence is **backed by HTF (`1H` or `4H`) wick/swing SMT divergence** aligned with bias.
   - If both align → **Grade `A++`**.
4. **Path B — Manipulation into Key Level Setup (No HTF SMT Support)**:
   - Wait for post-open manipulation to drive price into a key PD array or liquidity level:
     - First Presented FVG (`FPFVG`) or Reflected FVG `[OPEN QUESTION #1]`
     - `BC`/`CB` `[OPEN QUESTION #3]`
     - `PDH`/`PDL`, `NY High`/`NY Low`, `RTH ORG Gap` `[OPEN QUESTION #5]`
     - Mitigation Block, Breaker Block, Suspension Block `[OPEN QUESTION #2]`, or HTF OB/FVG CE
   - Once price taps/reacts at the key level, wait for `1m` `ES` vs `NQ` SMT divergence.
5. **Entry**:
   - Execute on the **sentiment side that has NOT taken liquidity** (the stronger asset making a Higher Low in a bullish SMT, or weaker asset making a Lower High in a bearish SMT). `[OPEN QUESTION #4 — confirm exact trigger: market on candle close, limit at FVG/OB, or stop above/below wick]`
6. **Stop Loss**:
   - Placed just beyond the nearby diverging swing wick.
7. **Targets & Partials**:
   - Target opposing ERL (session high/low, PDH/PDL, unmitigated HTF FVG) and/or fixed R:R milestones. `[OPEN QUESTION #4 — confirm exact R:R targets & partial percentages]`
8. **Invalidation**:
   - Price closes beyond the diverging wick / invalidates the SMT leg, or breaks the key PD array's CE/MT with a body close.

---

## Model 2: Index Futures AM & PM Session Models (6 Daily Templates)
- **Source**: Month 10 L10–L14 (`2017/month-10`).
- **Instruments**: `ES`/`MES`, `NQ`/`MNQ`, `YM`.
- **Timeframes**: Daily / 4H (HTF Recapitalization Filter) → 1H / 15m (PD Arrays) → 5m / 1m (Execution).

### 6 Intraday Index Templates
1. **Two-Session Up Close**: AM Rally → Lunch Consolidation → PM Rally into 15:00–16:00 High.
2. **Two-Session Down Close**: AM Decline → Lunch Consolidation → PM Decline into 15:00–16:00 Low.
3. **AM Rally / PM Reversal**: AM pushes into HTF 4H/Daily Premium array → Lunch/PM reverses down.
4. **AM Decline / PM Reversal**: AM drops into HTF 4H/Daily Discount array → Lunch/PM reverses up.
5. **Consolidation AM Rally / PM Decline**: Choppy range day; AM fades up, PM fades down (`~14:00` exit).
6. **Consolidation AM Decline / PM Rally**: Choppy range day; AM fades down, PM fades up (`~14:00` exit).

### Step-by-Step Flow
1. **HTF Recapitalization Filter**: Check if price is approaching a `4H/Daily` PD array (high odds of reversal/bounce) vs. only `15m/60m` arrays (trending sessions slice through `15m/60m` arrays). Prioritize **nested** `15m/60m` inside `4H/Daily` arrays.
2. **AM Session (`09:30–12:00` ET)**:
   - Inspect **AM Index SMT (`05:00–09:30` ET)** across `ES`/`NQ`/`YM` (must be obvious).
   - Observe **Index Opening Range (`09:30–10:30` ET)**, especially peak volume `09:30–10:00`.
   - **Entry A (Strength)**: Buy-on-Stop (or pullback to FVG/OB) on the stronger index showing Higher Low SMT.
   - **Entry B (Turtle Soup Weakness)**: Fade the lone index that swept liquidity while the other two failed to sweep.
   - **Hold Window**: Target `10:30–11:00` AM ET; flatten or protect before **NY Lunch (`12:00–13:00` ET)**.
3. **PM Session (`13:00–16:00` ET)**:
   - Inspect **PM Index SMT (`12:00–15:00` ET)** across Lunch lows/highs.
   - Look for `14:00` acceleration; note `15:00` Bond Close often drives the final `15:00–16:00` opposite daily extreme.
   - **Hold Window**: `15:00–16:00` on trending templates; exit around `14:00` on consolidation templates.
4. **Stop & Invalidation**: Beyond the SMT sweep extreme or HTF array invalidation; abort if opposite template confirms after Lunch.

---

## Model 3: ICT Core 3 Entry Patterns
- **Source**: Month 4, Month 12 L4–L8, Trading Plan Series.
- **Precedence Rule**: Always check **Breaker** first, then **Turtle Soup**, then **Fair Value / OTE**.

### Pattern 3A: Breaker Entry (Highest Precedence / Missed-Entry & Pyramiding)
1. **Trigger**: Liquidity sweep beyond an old high/low + energetic displacement breaking the intervening swing (MSS).
2. **Zone**: Last opposing candle(s) at the broken intervening swing.
3. **Entry**: Limit or Stop entry on return to the Breaker open/body.
4. **Stop**: Beyond the sweep extreme (or safely beyond the Breaker body + buffer).
5. **Targets**: Opposing ERL (`1.0`), then `127%` and `162%` Fib extensions.
6. **Invalidation**: Full candle body close through the Breaker.

### Pattern 3B: Turtle Soup (ERL Stop Raid into HTF PD Array)
1. **Trigger**: Price sweeps an obvious BSL/SSL pool (`PDH`/`PDL`, session H/L, EQH/EQL) directly into an HTF PD array (OB, FVG, Rejection Block) inside a Kill Zone / Opening window.
2. **Entry**: Limit/market fade on rejection + LTF MSS (or immediately upon sweep into nested HTF array with SMT).
3. **Stop**: Beyond the raid wick high/low (FX rule: `>25` pip overrun invalidates intraday raid; indices: beyond sweep wick + buffer).
4. **Targets**: Return to `50%` Equilibrium (first partial), then opposing IRL/ERL.
5. **Invalidation**: Acceptance (body closes) beyond the swept liquidity level.

### Pattern 3C: Fair Value / OTE Retracement
1. **Trigger**: Clear displacement leg breaking structure, leaving an FVG overlapping the `62%–79%` OTE zone (`70.5%` sweet spot) and/or an Order Block.
2. **Entry**: Limit order at FVG open, FVG CE (`50%`), or `70.5%` OTE inside Discount (buys) / Premium (sells).
3. **Stop**: Below the origin swing low (conservative) or below the OB Mean Threshold / FVG distal edge (aggressive).
4. **Targets**: Originating swing high/low (`1.0`), `127%`, `162%` extensions.
5. **Invalidation**: Body close beyond OB Mean Threshold or FVG CE/distal boundary.

---

## Model 4: Market Maker Buy / Sell Model (MMBM / MMSM)
- **Source**: Month 4 L7, Month 12 L5–L7.
- **Timeframes**: HTF PD Array (`4H/Daily`) + Execution (`15m/5m/1m`).

### Step-by-Step Flow (MMBM — mirror for MMSM)
1. **Original Consolidation**: Identify a clean range with resting BSL above it.
2. **Sell-Side of the Curve**: Price breaks downward from consolidation, engineering lower highs/lows toward an HTF Discount PD array (Daily/4H OB, FVG, or SSL). Track intermediate opposing OBs left on this leg.
3. **Smart Money Reversal (SMR)**: Inside the HTF Discount array during an active time window, price prints a liquidity sweep + SMT divergence + energetic MSS upward.
4. **Buy-Side of the Curve (Re-Accumulation)**:
   - Entry 1 at SMR (Breaker / FVG / OTE).
   - Entry 2 (Continuation / Pyramid) at **Reclaimed Order Blocks** (the left-side OBs now reclaimed as support) or fresh FVGs / Propulsion Blocks.
5. **Terminus**: Full exit at Original Consolidation BSL (and opposing HTF Premium array).
6. **Invalidation**: Loss of the SMR swing low or failure to hold a Reclaimed OB / Propulsion Block Mean Threshold.

---

## Model 5: Intraday Power Three & CBDR / Killzone Daytrade
- **Source**: Month 8 L1–L6, Month 9 L1–L6.
- **Primary Use**: FX pairs (and conceptual AMD overlay for indices).

### Step-by-Step Flow
1. **Pre-Session Filters**:
   - Check IPDA 20/40/60-day bias and HTF PD array proximity.
   - Measure **CBDR (`14:00–20:00` ET, bodies-only)**: skip London if `>50` pips (sweet spot `20–30`). Skip if Asian Range `>40` pips, prior day `>2x` 5-day ADR, 3 consecutive daily closes, or FOMC/NFP day.
2. **Judas Swing (Manipulation)**:
   - In a bullish bias, wait for price to drop **below Midnight NY Open (`00:00` ET)** during London (`02:00–04:00`) or NY (`07:00–10:00`) into a Discount PD array / Asian Low sweep.
   - Confirm via **Rule of Four** confluence (0:00 GMT Pivots, CBDR SDs `1–3`, Asian SDs, Flout `0.5` SDs).
3. **Entry**: Breaker, Turtle Soup, or FVG/OTE on `5m`/`15m`.
4. **Stop & Management**: Never move stop to breakeven before reaching `40–50%` of projected daily range. Take profit `15` pips ahead of full ADR (FX rule) or at London Close (`10:00–12:00` ET).

---

## Model 6: One Shot One Kill (OSOK — Weekly Swing)
- **Source**: Month 7 L1–L6.
- **Goal**: Capture one high-probability `50–75` pip (or equivalent weekly index) expansion leg per week.

### Step-by-Step Flow
1. **Weekly Profile Selection**: Determine likely weekly template on Sunday/Monday (e.g., Classic Tuesday/Wednesday LOW in a bullish week; avoid Seek & Destroy).
2. **Time Window**: Wait for **Monday–Wednesday** (`76%` odds of forming weekly extreme) to raid liquidity into an HTF Daily/4H Discount (or Premium) PD array.
3. **Entry**: Enter via Breaker / Turtle Soup / OTE during London or NY Killzone on Tue/Wed.
4. **Targets**: Hold for `30–50%` of weekly range by Wednesday London Close, trailing into Thursday/Friday ERL terminus (`127%/162%` extensions).

---

## Model 7: Universal Trade Plan & Risk Management Rules
- **Source**: Month 3 L1–L3, Month 6 L8, Month 12 L8, Trading Plan L1–L7.
- **Position Sizing**: Max `1%` standard risk (`2%` absolute cap). After a losing streak / drawdown, **cut risk by 50%** until `50%` of the drawdown is recovered.
- **Partial & Breakeven Ladder**:
  - **TP1 (First Logical ERL / 1:2–1:3)**: Close `50%` → move stop to Breakeven (never move to BE prematurely before TP1 or `40–50%` of daily range).
  - **TP2 (`127%` Extension / Major ERL)**: Close `30%`.
  - **TP3 (`162%` Extension / HTF Terminus)**: Close `10–20%`, optionally leaving a `10%` runner.
- **4 Mandatory Abort Triggers**:
  1. Opposing HTF PD array produces a strong displacement rejection against your trade.
  2. Correlated SMT flips against your direction.
  3. Candle body closes decisively through your entry OB Mean Threshold, FVG CE, or Breaker.
  4. Active session / killzone window ends without expected expansion (time-based stop).
