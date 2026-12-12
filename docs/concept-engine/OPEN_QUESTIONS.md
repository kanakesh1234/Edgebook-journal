# Open Questions — Resolved Log

All 9 Phase 1 questions have been answered and locked in by the user. One item (`Reflected FPFVG`) remains intentionally skipped because it is absent from all 124 mentor `.md` files.

1. **FPFVG & Reflected FPFVG** — **RESOLVED**:
   - `FPFVG` = first `1m` FVG after `09:30` ET. Valid only if displacement took nearby `1m` liquidity (swing H/L or EQH/EQL); otherwise mark `unqualified`, draw faded, and exclude from model key levels.
   - Carry-forward until a candle body closes through the distal edge, then flip to `IFVG` with trading-day age label (e.g., `"Mon FPFVG, 3d old"`).
   - `Reflected FPFVG` = absent from all 124 mentor `.md` files → **flagged as undefined and skipped**.
2. **Suspension Block** — **RESOLVED (Tier 2)**:
   - Candle (or small cluster) suspended between a void/gap below AND a void/gap above on any timeframe. Box around candle range connected to both voids; reactions at high, low, and `50%`; invalidated when a body closes fully through.
3. **`BC / CB`** — **RESOLVED**: Speech-to-text error for **`BISI / SIBI`**. Standardized everywhere.
4. **NY 9:30 Open Model & Weighted SMT** — **RESOLVED**:
   - Settle `09:30–09:33` ET; first eligible candle `09:34` ET.
   - SMT valid whenever formed; scored by configurable TF weight (`1D > 4H > 1H > 15m > 5m > 1m`) × recency × proximity. Aligned HTFs stack; conflicting HTFs resolve in favor of the higher timeframe.
   - `A++` = `1m` ES/NQ wick divergence backed by nearby recent HTF divergence; without HTF backing, require key-level tap first (`FPFVG`, `PDH`/`PDL`, `NY H/L`, `RTH ORG Gap`, Mitigation Block, `BISI`/`SIBI`).
   - Entry on sentiment side that did NOT take liquidity (candle close confirming divergence, limit allowed at `1m` FVG/OB); stop just beyond nearby wick; minimum `5:1` R:R; partials at nearby PD arrays (user-configurable size).
5. **RTH ORG Gap & Previous Day Close** — **RESOLVED**: `PDC` = prior `16:00` ET RTH close; `RTH ORG Gap` = `16:00` ET close → `09:30` ET open with `50%` CE.
6. **Defaults** — **RESOLVED**: Index futures clocks for `NQ/MNQ/ES/MES/YM/RTY` + FX clocks for FX + `NY H/L` = `09:30–16:00` ET; OB = last consecutive opposing candle(s) before MSS/displacement, box body open to wick extreme, `MT = 50%` body; FVG stays active until body closes through distal edge → `IFVG`, logging `CE` touches as reactions.
