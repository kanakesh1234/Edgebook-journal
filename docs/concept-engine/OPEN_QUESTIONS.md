# Open Questions — Resolved Log

All 9 Phase 1 questions have been answered and locked in by the user. One item (`Reflected FPFVG`) remains intentionally skipped because it is absent from all 124 mentor `.md` files.

1. **FPFVG & Reflected FPFVG** — **RESOLVED**:
   - `FPFVG` = first `1m` FVG after `09:30` ET. Valid only if displacement took nearby `1m` liquidity (swing H/L or EQH/EQL); otherwise mark `unqualified`, draw faded, and exclude from model key levels.
   - Carry-forward until a candle body closes through the distal edge, then flip to `IFVG` with trading-day age label (e.g., `"Mon FPFVG, 3d old"`).
   - `Reflected FPFVG` = absent from all 124 mentor `.md` files → **flagged as undefined and skipped**.
2. **Suspension Block** — **RESOLVED (Daily-Only, Corrected in `6df0408`)**:
   - Restricted strictly to **Daily (`1D`)** candles: a Daily candle (or small 1–2 day cluster) suspended between a lower Daily void/gap AND an upper Daily void/gap. Zero lookahead (appears only after the completing Daily candle closes), carried forward onto lower timeframes with dynamic trading-day age labels (`"Daily Suspension Block, Nd old"`), reactions at high, low, and `50%`, and invalidated only when a subsequent Daily candle body closes fully through.
3. **`BC / CB`** — **RESOLVED**: Speech-to-text error for **`BISI / SIBI`**. Standardized everywhere.
4. **NY 9:30 Open Model & Weighted SMT** — **RESOLVED**:
   - Settle `09:30–09:33` ET; first eligible candle `09:34` ET.
   - SMT valid whenever formed; scored by configurable TF weight (`1D > 4H > 1H > 15m > 5m > 1m`) × recency × proximity. Aligned HTFs stack; conflicting HTFs resolve in favor of the higher timeframe.
   - `A++` = `1m` ES/NQ wick divergence backed by nearby recent HTF divergence; without HTF backing, require key-level tap first (`FPFVG`, `PDH`/`PDL`, `NY H/L`, `RTH ORG Gap`, Mitigation Block, `BISI`/`SIBI`).
   - Entry on sentiment side that did NOT take liquidity (candle close confirming divergence, limit allowed at `1m` FVG/OB); stop just beyond nearby wick; minimum `5:1` R:R; partials at nearby PD arrays (user-configurable size).
5. **RTH ORG Gap & Previous Day Close** — **RESOLVED**: `PDC` = prior `16:00` ET RTH close; `RTH ORG Gap` = `16:00` ET close → `09:30` ET open with `50%` CE.
6. **Defaults** — **RESOLVED**: Index futures clocks for `NQ/MNQ/ES/MES/YM/RTY` + FX clocks for FX + `NY H/L` = `09:30–16:00` ET; OB = last consecutive opposing candle(s) before MSS/displacement, box body open to wick extreme, `MT = 50%` body; FVG stays active until body closes through distal edge → `IFVG`, logging `CE` touches as reactions.

---

## Review-Loop Open Questions (Logged Without Guessing)

1. **`1m` Mitigation Blocks in `Normal` Density**: After filtering `1m` Mitigation Blocks to require displacement, they are much quieter, but on choppy days `1m` Mitigation Blocks can still appear alongside `15m`/`1m` Breakers. Should `1m` Mitigation Blocks remain visible in `Normal` density (lower priority than Breakers) or be shown only in `Full` density?
2. **`Reflected FPFVG` (Pre-Tier 3 Reminder)**: Still absent from all 124 mentor `.md` files and currently skipped. Before we build the Tier 3 Guided NY 9:30 Checklist (which lists key levels when HTF SMT is absent), please confirm whether to keep `Reflected FPFVG` skipped or supply your rule for it.

