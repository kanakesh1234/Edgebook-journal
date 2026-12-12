# ICT Concept Engine — Detection & Architecture Specification

This specification defines a **pure, deterministic, strictly no-lookahead, multi-timeframe TypeScript detection engine** cleanly separated from React/UI code (`src/lib/concept-engine/`). It plugs directly into Edgebook's existing backtesting store (`src/lib/backtesting/store.ts`), O(log N) MTF aggregator (`src/lib/backtesting/engine/candle-aggregator.ts`), and `lightweight-charts` v5 primitive pipeline (`src/components/backtesting/chart.tsx`).

---

## 1. Core Architectural Guarantees

### 1.1 Strict Zero-Lookahead Contract (Non-Negotiable)
- Every detector function accepts **only** candles with `candle.time <= replayTime` (plus forming-bar state sliced via `sliceProjectedCandles(base, replayTime)`).
- Every emitted `ConceptObject` carries two timestamps:
  - `startTime`: The candle time where the visual object begins on the chart (e.g., Candle 1 of an FVG, or the OB candle).
  - `confirmedAt`: The **earliest timestamp** at which the concept becomes knowable without future data (e.g., close of Candle 3 for an FVG; close of the displacement/MSS candle for an OB or Breaker; close of the 3rd candle for a 3-bar Swing High/Low).
- **Hard Invariant**: The UI and reaction engine **never** render or trigger a concept while `replayTime < concept.confirmedAt`. Unit tests will enforce this by running a **Prefix Equivalence Property Test**: for every timestamp `T`, `detect(candles.slice(0, k))` MUST equal `detect(fullCandles).filter(c => c.confirmedAt <= T)` (up to state mutations that only happen after `T`).

### 1.2 Multi-Timeframe (MTF) Architecture
- Reuses `buildProjectedTimeframeBase()` and `sliceProjectedCandles()` from `src/lib/backtesting/engine/candle-aggregator.ts` (already O(log N) and zero-lookahead).
- **Supported Detection Timeframes**: `1m`, `5m`, `15m`, `1h`, `4h`, `1D`, `1W`.
- **HTF → LTF Projection**: Concepts detected on any HTF (`1W`, `1D`, `4h`, `1h`, `15m`) are projected automatically onto the active chart timeframe (e.g., `1m`) with a `sourceTimeframe` badge (e.g., `4H OB`, `1D FVG`, `Mon FPFVG · 3d`).
- **Incremental Evaluation**: On each 1m replay tick, only `1m` detectors run on the new bar; HTF detectors re-run **only** when a new HTF bar closes (or when a forming HTF bar updates an active reaction check). This keeps frame time `< 2ms` during high-speed playback.

### 1.3 Dual-Instrument ES vs. NQ SMT Support (Zero Paid Data Needed)
- Edgebook's `store.ts` already loads multiple simultaneous instruments (`instruments: ['MNQ', 'MES']` or `['NQ', 'ES']`) via `/api/market-data` and syncs them on the same `currentTime` clock.
- The SMT detector accepts `{ primary: CandleSeries, correlated: CandleSeries }` (auto-pairing `NQ↔ES` and `MNQ↔MES`, or user-selected pair).
- If a session only has 1 instrument loaded, the engine degrades gracefully: all single-instrument concepts run normally, and the SMT module surfaces a one-click prompt to add the paired symbol (`+ Add MES for SMT`) using the existing free `/api/market-data` loader.

---

## 2. Core Data Schema (`src/lib/concept-engine/types.ts`)

```ts
export type ConceptTimeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1D' | '1W';
export type ConceptDirection = 'bullish' | 'bearish' | 'neutral';
export type ConceptStatus = 'active' | 'touched' | 'mitigated' | 'inverted' | 'swept' | 'expired';

export type ConceptType =
  // Structure & Ranges
  | 'swing_high' | 'swing_low' | 'ith' | 'itl'
  | 'mss' | 'displacement' | 'dealing_range' | 'ote_zone'
  // Liquidity
  | 'bsl' | 'ssl' | 'eqh' | 'eql'
  | 'pdh' | 'pdl' | 'pwh' | 'pwl' | 'pdc'
  | 'session_high' | 'session_low' | 'ny_high' | 'ny_low'
  | 'rth_org_gap' | 'midnight_open'
  // PD Arrays
  | 'order_block' | 'fvg' | 'ifvg'
  | 'fpfvg' | 'reflected_fpfvg'
  | 'breaker_block' | 'mitigation_block' | 'rejection_block'
  | 'reclaimed_ob' | 'propulsion_block' | 'vacuum_block'
  | 'suspension_block' | 'liquidity_void' | 'volume_imbalance'
  | 'consequent_encroachment' | 'mean_threshold'
  // Intermarket
  | 'smt_divergence'
  // Time / Session
  | 'kill_zone' | 'opening_range' | 'settle_window' | 'cbdr' | 'ipda_range';

export interface ConceptObject {
  id: string;                      // Deterministic hash: `${symbol}:${tf}:${type}:${startTime}`
  symbol: string;                  // e.g. 'MNQ'
  correlatedSymbol?: string;       // e.g. 'MES' (for SMT)
  type: ConceptType;
  timeframe: ConceptTimeframe;
  direction: ConceptDirection;
  status: ConceptStatus;

  // Time bounds (Unix seconds, strictly no-lookahead)
  startTime: number;               // Visual origin on chart
  endTime: number | null;          // null = carry forward to current replayTime
  confirmedAt: number;             // Earliest timestamp knowable
  mitigatedAt?: number;            // When swept/filled/invalidated

  // Price geometry
  high: number;
  low: number;
  midpoint?: number;               // CE (50% of FVG/wick) or MT (50% of OB body)
  // For SMT slope lines (two anchor points on primary + correlated)
  anchors?: {
    t1: number; p1: number;
    t2: number; p2: number;
    corrT1?: number; corrP1?: number;
    corrT2?: number; corrP2?: number;
  };

  // Carry-forward & teaching metadata
  label: string;                   // Dynamic e.g. "Mon FPFVG · 3d" or "4H Bear OB"
  reason: string;                  // Concise machine-generated why it was flagged
  lectureRef: string;              // e.g. "Month 4 · Lecture 12 (FVGs)"
  priority: number;                // 1–10 for label collision & visual layering
}

export interface ReactionEvent {
  id: string;
  conceptId: string;
  symbol: string;
  time: number;                    // Exact candle where reaction occurred
  price: number;
  kind: 'tap' | 'ce_respect' | 'mt_respect' | 'sweep_reject' | 'smt_confirm' | 'inversion' | 'invalidation';
  headline: string;                // Short plain note anchored to chart
  detail: string;                  // Expandable explanation with lecture citation
  confluenceIds: string[];         // Other concepts reacting simultaneously (e.g. FPFVG + CE + 1m SMT)
}
```

---

## 3. Algorithm-Level Detection Rules

### 3.1 Swing High / Low & Larry Williams Hierarchy
- **Inputs**: Closed candles `C[0..n]` on timeframe `T`.
- **STH**: At index `i = n - 1`, `C[i].high > C[i-1].high && C[i].high > C[i+1].high`.
  - `startTime = C[i].time`, `confirmedAt = C[i+1].time + barDuration(T)`.
- **STL**: Symmetric with `.low <`.
- **ITH / ITL**: Track last 3 STHs `(h1, h2, h3)`. If `h2.price > h1.price && h2.price > h3.price`, promote `h2` to `ITH` at `confirmedAt = h3.confirmedAt`. (Symmetric for `ITL`.)
- **Edge Case**: Equal adjacent highs/lows (`C[i].high === C[i+1].high`): treat plateau as a single swing candidate until a lower candle closes to the right.
- **Draws**: Subtle wick dot/tick + optional `BSL`/`SSL` horizontal ray extending right until swept.

### 3.2 Displacement & Market Structure Shift (MSS)
- **Inputs**: Closed candles `C`, active STH/STL list, rolling 14-bar median body size `medBody`.
- **Displacement Candle**: `|C[i].close - C[i].open| >= 1.8 * medBody` AND body-to-range ratio `>= 0.60` (minimal wicks).
- **Bullish MSS**: Candle `C[i]` **closes** above the most recent unbroken STH (or ITH) with displacement (or leaves an FVG in the break leg). `confirmedAt = C[i].time + barDuration(T)`.
- **Bearish MSS**: Symmetric below STL/ITL.
- **Draws**: Horizontal dashed structural break line from broken swing to break candle with `MSS` label.

### 3.3 Liquidity Pools (BSL, SSL, EQH, EQL, Session & Reference Levels)
- **EQH / EQL**: Cluster 2+ unbroken STHs (or STLs) within tolerance `tol = max(0.15 * ATR(14), 2 * tickSize)` separated by at least 3 bars and at most 60 bars.
  - `confirmedAt` = `confirmedAt` of the 2nd swing.
  - **Swept**: When a subsequent candle's high exceeds `max(cluster.high)` (or low breaks `min(cluster.low)`).
- **PDH / PDL / PWH / PWL / Midnight Open / Session Highs & Lows**:
  - Computed strictly from prior completed America/New_York calendar day / week / session window.
  - `confirmedAt` = session close timestamp (e.g., `PDH`/`PDL` confirmed at `17:00` ET / new trading day open; `Asia H/L` at `00:00` ET; `London H/L` at `05:00` ET).
  - Carried forward with age badge (`PDH`, `Asia H`, `London L`) until swept or superseded by next day's level.
- **Draws**: Crisp hairline horizontal ray with right-aligned pill tag (`BSL`, `EQH`, `PDH`, `Asia L`), turning muted/strikethrough (`swept`) with a subtle `×` marker once raided.

### 3.4 Fair Value Gap (FVG), CE & Inversion FVG (IFVG)
- **Inputs**: 3 consecutive closed candles `C[i-2], C[i-1], C[i]` on timeframe `T`.
- **Bullish FVG (BISI)**: `C[i-2].high < C[i].low` AND gap size `>= minGap` (`1 * tickSize` on 1m, `0.1 * ATR` on HTF to filter noise).
  - `low = C[i-2].high`, `high = C[i].low`, `midpoint (CE) = (high + low) / 2`.
  - `startTime = C[i-2].time`, `confirmedAt = C[i].time + barDuration(T)`.
- **Bearish FVG (SIBI)**: `C[i-2].low > C[i].high`. Symmetric.
- **Lifecycle**:
  - `active` → `touched` when a later candle's wick enters `[low, high]`.
  - `mitigated` when price trades through `CE` or fills distal edge (exact rule pending `OPEN_QUESTIONS.md #9`).
  - `inverted` (`IFVG`): When a candle **body closes** completely beyond the distal edge (`close < low` for BISI; `close > high` for SIBI), emit a linked `ifvg` object with flipped direction.
- **Draws**: Translucent shaded rectangle extending right to `replayTime` (or `mitigatedAt`), dotted `CE` midline, compact label (`15m FVG`, `1W FVG`).

### 3.5 Order Block (OB) & Mean Threshold (MT)
- **Inputs**: Closed candles `C`, confirmed MSS / Displacement events.
- **Bullish OB**: Given a Bullish MSS/Displacement starting at index `k`, scan backward from `k - 1` for the last down-close candle (`close < open`) — blending adjacent consecutive down-close candles into one block if contiguous.
  - `bodyHigh = max(open, close)` of first down candle; `bodyLow = min(open, close)` of lowest down candle; `wickLow = min(low)`.
  - `high = bodyHigh`, `low = wickLow` (body-vs-wick boundary pending `OPEN_QUESTIONS.md #8`), `midpoint (MT) = (bodyHigh + bodyLow) / 2`.
  - `startTime = firstDownCandle.time`, `confirmedAt = mssCandle.time + barDuration(T)`.
- **Bearish OB**: Symmetric for last up-close candle(s) before Bearish MSS.
- **Invalidation**: Body close beyond `MT` (weakening warning) or beyond distal edge (`invalidation`).
- **Draws**: Distinct bordered box (different tint from FVG), dashed `MT` line, label (`4H OB`, `1H OB`).

### 3.6 Breaker Block & Mitigation Block
- **Breaker Block**:
  - Detect pattern `(Swing A → Liquidity Sweep of prior Swing B → MSS breaking Swing A)`.
  - **Bullish Breaker**: Intervening Swing A is a Swing High; sweep took out a prior Swing Low; MSS broke above Swing A. Zone = last up-close candle(s) at Swing A.
  - **Bearish Breaker**: Symmetric.
  - `confirmedAt` = close of the MSS candle. `priority = 9` (highest in 7-tier matrix).
- **Mitigation Block**:
  - Detect **Failure Swing**: `(Swing A → Pullback fails to sweep prior Swing B → MSS breaking Swing A)`.
  - Zone = last opposing candle(s) at the failure swing. `confirmedAt` = close of MSS candle.
- **Draws**: High-contrast box with `BRK` / `MIT` badge and precedence indicator.

### 3.7 Rejection Block, Propulsion Block, Vacuum Block, Liquidity Void, Volume Imbalance
- **Rejection Block**: At a confirmed STH/STL where wick length `>= 40%` of total candle range, zone = `[highestBody, wickHigh]` (bearish) or `[wickLow, lowestBody]` (bullish).
- **Propulsion Block**: Down-close candle whose low taps an active Bullish OB (without closing below its MT) followed immediately by bullish displacement; `MT = 50%` of propulsion body (strict invalidation on MT breach).
- **Vacuum Block**: True gap `C[i-1].high < C[i].low` (or vice versa) across 2 consecutive candles (typically session open or news release).
- **Volume Imbalance**: Gap between consecutive bodies (`max(O,C)[i-1] < min(O,C)[i]`) with overlapping wicks.
- **Liquidity Void**: 1–3 wide-body displacement candles (`>= 2.5 * medBody` cumulative) with zero opposite close; body-to-body `50%` midpoint.

### 3.8 Finalized User-Defined Concepts
- **First Presented FVG (`fpfvg`)**:
  - First `1m` FVG (`BISI`/`SIBI`) formed after `09:30` ET.
  - **Qualification**: Displacement candle (Candle 2) must sweep nearby `1m` liquidity (any recent `1m` swing high/low or `EQH`/`EQL` within lookback). If no liquidity was swept, set `qualified: false` (drawn faded, excluded from model key-level triggers).
  - **Carry-Forward**: Remains active until a candle **body closes** through its distal edge, then flips to `IFVG` with trading-day age label (e.g., `"Mon FPFVG, 3d old"`).
  - **Reflected FPFVG**: Undefined in mentor notes — skipped.
- **Suspension Block (`suspension_block`, Daily-Only, Tier 2)**:
  - **Daily (`1D`) timeframe ONLY** (removed from `1m`/`5m`/`15m`/`1h`/`4h`). A Daily candle (or 1–2 day cluster) bounded by a price gap / volume imbalance / liquidity void **below AND above** it.
  - **Zero Lookahead**: Appears only after the completing Daily candle has closed (`confirmedAt <= replayTime`).
  - **Carry-Forward**: Projected onto lower timeframes with dynamic trading-day age label (e.g., `"Daily Suspension Block, 3d old"`). Log reactions at high, low, and `50%` midpoint. Invalidated only when a completed Daily candle body closes fully through the block.
- **RTH ORG Gap (`rth_org_gap`) & Previous Day Close (`pdc`)**:
  - `pdc`: Prior trading day's `16:00` ET RTH close.
  - `rth_org_gap`: Zone `[min(pdc, 09:30 open), max(pdc, 09:30 open)]` with `50%` CE midpoint.

### 3.9 ES vs. NQ SMT Divergence (Weighted MTF + Recency/Proximity Scoring)
- **Config File (`src/lib/concept-engine/config.ts`)**: All timeframe weights, recency decay half-lives, and price-proximity scaling parameters live in config (never hardcoded):
  - Default weights: `1D: 1.00 > 4h: 0.80 > 1h: 0.62 > 15m: 0.45 > 5m: 0.28 > 1m: 0.15`.
- **Scoring**:
  - Every detected SMT divergence (valid whenever it forms — no hard day cutoff) receives `score = tfWeight * recencyFactor(age) * proximityFactor(priceDistance / ATR)`.
  - A recent nearby `1H` SMT can outscore an old, distant `Daily` SMT.
  - **Confluence & Conflict**: Aligned HTF SMTs stack (`totalScore = sum`, listing every agreeing TF in the checklist). When HTFs conflict (bullish vs. bearish), the **higher timeframe wins** and the checklist explicitly flags the conflict and winner.
- **Draws**: Diagonal SMT slope line connecting diverging wicks `(t1, p1) → (t2, p2)`, with **stroke width and opacity scaled by timeframe weight & recency** (thickest/most opaque for Daily/4H, fainter for lower TFs and older divergences), labeled with timeframe (e.g., `"4H SMT"`).
- **Unit Tests**: Dedicated unit tests cover timeframe weighting, recency/proximity override, multi-TF stacking, and HTF conflict resolution.

---

## 4. Carry-Forward & Reaction Note Engine

### 4.1 Level Carry-Forward & Dynamic Age Labels
- Active unmitigated concepts with `endTime === null` automatically extend their right edge to `replayTime`.
- Label formatter computes trading-day age relative to `replayTime` in `America/New_York`:
  - Same day: `"FPFVG · 09:31"`, `"4H OB"`
  - Prior days: `"Mon FPFVG · 3d"`, `"Tue PDH · 2d"`, `"1W FVG"`
- **Clutter Control**: Automatically prune/fade concepts older than configurable TTL (e.g., 5 trading days for 1m FPFVG, 20/40/60 trading days for Daily IPDA levels) or outside `±2.5x` visible price range.

### 4.2 Exact-Moment Reaction Detection (No Spoilers)
- Evaluated **only** when the current replay candle `C[now]` closes (or hits a level intra-bar):
  1. Check intersection of `C[now]` against all active concepts (`confirmedAt < C[now].time`).
  2. Classify interaction:
     - `tap`: Wick enters zone without closing through.
     - `ce_respect` / `mt_respect`: Wick touches `CE`/`MT` and candle body closes back on the respecting side.
     - `sweep_reject`: Wick exceeds BSL/SSL/PDH/PDL and body closes back inside the range.
     - `smt_confirm`: Active SMT confirms within `±3` bars of the level tap.
  3. **Composite Reaction Synthesis**: Group simultaneous triggers on the same bar into one concise chart-anchored note — e.g.:
     > `"Price returned to Mon FPFVG (3d), respected CE, printed 1m SMT vs MES, and reversed."`
  4. Never fires before `C[now]` completes the reaction.

---

## 5. Rendering & UI Integration Plan

- **Canvas Layer (`ConceptOverlayPrimitive`)**: Implements `lightweight-charts` v5 `ISeriesPrimitive<Time>` attached to `seriesRef.current` **before** `DrawingsPrimitive` so user drawings always stay on top. Renders boxes, rays, CE/MT dotted midlines, and SMT slope lines with Apple-style muted opacity and Edgebook CSS variables.
- **Label Collision Avoidance**: Greedy vertical slot solver on the right-hand price edge & reaction anchors — nudges overlapping pills by `18px` increments and groups low-priority badges when zoomed out.
- **Click-to-Explain Popover**: Hit-test concept boxes/lines on pointer click → opens a calm Liquid Glass card with: plain-English definition, why it was flagged here, mentor lecture/month citation, and `"Show me another example"` (jumps replay to another detected instance in the loaded history).
- **Feature Flag**: Controlled by `conceptEngineEnabled` in the backtesting UI (default toggleable in top bar); when OFF, the backtesting engine behaves **100% identically to v1**.
