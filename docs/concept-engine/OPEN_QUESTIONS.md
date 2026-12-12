# Open Questions — Mentor Definitions Needed Before Phase 2

Every one of the 124 mentor `.md` files across all 14 courses was read and searched in full. Rather than silently inventing rules for concepts that are **absent, newer (post-2017 ICT), or contradictory** in the saved notes, each gap is listed below. Please answer these so Phase 2 encodes your exact rules.

---

### 1. First Presented FVG (`FPFVG`) & First Presented Reflected FVG
- **What we found**: `0` occurrences across all 124 mentor files (this is a newer ICT concept not in the 2016–2017 Core Content).
- **Questions**:
  1. What exact time window defines the **First Presented FVG**? (e.g., the very first `1m` FVG formed after `09:30` AM NY RTH open? Or `09:30–10:00`?)
  2. What is your exact definition of a **First Presented Reflected FVG**?
  3. How many trading days should an FPFVG carry forward on the chart before expiring (e.g., 5 trading days / full week), and does a body close through it invalidate it or keep it as an Inversion FPFVG?

### 2. Suspension Block
- **What we found**: `0` ICT PD-array occurrences across all 124 files (only two car-suspension analogies in Month 2 L5 and Month 5 L15).
- **Questions**:
  1. What exact candle structure defines a **Suspension Block**? (e.g., a candle suspended between two Volume Imbalances / gaps on both open and close, or another rule?)
  2. Which timeframes should we detect it on, and what invalidates it?

### 3. `BC / CB`
- **What we found**: `0` occurrences of `BC` or `CB` in the 124 files (Core SMC lecture uses `BISI` / `SIBI`).
- **Question**: What does `BC / CB` stand for in your notes? (e.g., `BISI`/`SIBI`, `Breaker`/`Mitigation`, or specific buy/sell candles?)

### 4. New York 9:30 Open Model (`9:30 → 9:34` Settle Window, 1m Wick SMT, `A++` Grading & Targets)
- **What we found**: The `9:30–9:34` settle window and `A++` grading are not in the 2016–2017 notes (and Month 12 L4 explicitly says ICT avoids the 1m chart, whereas the Core SMC lecture calls 1m a "fractal microscope").
- **Questions**:
  1. **Settle Window**: Is the wait strictly `09:30–09:34` ET (so the `09:34` 1m candle is the first eligible entry/SMT candle), or `09:30–09:33`?
  2. **1m & HTF Wick SMT**: For `1H`/`4H` backing SMT, how recent can the `1H`/`4H` diverging candle be (e.g., within the current session / same day / last 2–3 bars)?
  3. **Entry Trigger on Non-Sweeping Side**: Once SMT prints, do you enter on candle close, limit on a `1m` FVG/OB, or market immediately?
  4. **Target R:R & Partials**: Your prompt truncated right at `"target RR"` — what are your exact R:R targets and partial percentages for this model (e.g., 1:2 partial 50%, 1:3 / opposing ERL full exit)?

### 5. RTH Opening Range Gap (`RTH ORG Gap`)
- **What we found**: Core SMC lecture briefly mentions the 9:30 AM RTH opening gap + fulcrum point (`[55:57–57:04]`), and Month 10 L10 defines the Index Opening Range as `09:30–10:30` AM NY.
- **Question**: Should we define `RTH ORG Gap` as the gap between **prior trading day's `16:00` ET RTH close** (or `16:15`?) and **today's `09:30` ET RTH open**, with its `50%` CE line — and how many days forward should unfilled ORG gaps carry?

### 6. Previous Day Closing Price (`PDC`)
- **What we found**: Not formally defined as a PD array in the 14 courses (notes use Midnight NY Open, 0:00 GMT Open, Sunday Open, and PDH/PDL).
- **Question**: Should `Previous Day Closing Price` use the **`16:00` ET RTH cash close** or the **`17:00` ET Globex settlement**?

### 7. Kill Zone & Session Clock Defaults
- **What we found**: Month 8 uses FX Killzones (`London 01:00–05:00`, `NY FX 07:00–10:00`, `London Close 10:00–12:00`), while Month 10 uses Index Futures clocks (`True Day 09:30–16:00`, `OR 09:30–10:30`, `AM 09:30–12:00`, `Lunch 12:00–13:00`, `PM 13:00–16:00`). Edgebook's current `kill-zones.ts` uses `Asia 20:00–00:00`, `London 02:00–05:00`, `NY AM 09:30–11:30`, `NY PM 13:30–16:00`.
- **Question**: Should the Concept Engine automatically use **Index Futures clocks (M10)** for `NQ/MNQ/ES/MES/YM/RTY` and **FX clocks (M8)** for FX pairs? And for `NY High/Low`, should it track full RTH (`09:30–16:00`) or NY AM (`09:30–12:00`)?

### 8. Canonical Order Block Rule (Minor Discrepancy Across M3 / M4 / M5 / M6)
- **What we found**:
  - Month 3 & 4: Last opposite candle (or consecutive opposite candles blended), body open-to-close, `MT = 50%` of body.
  - Month 4 L3 also mentions "lowest down candle with most body range near support".
  - Month 6 L5 says ignore a tiny encapsulated body next to a large candle.
- **Question**: For deterministic auto-detection, should we standardize on: **last opposite candle(s) blended before MSS/displacement, box from body open to wick extreme (or strictly body-to-body?), with `MT = 50%` of body**?

### 9. FVG Mitigation vs. Invalidation
- **What we found**: Month 4 L12 treats an FVG as filled when price trades through the full gap; Core SMC adds `CE` (`50%`) respect and `IFVG` inversion when a body closes through it.
- **Question**: Should an FVG stay `active` until **a candle body closes through its distal edge** (flipping it to an `IFVG`), while marking `CE` touches as reactions — or should a single wick fill mark it `mitigated` and hide it?
