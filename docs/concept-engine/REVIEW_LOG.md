# Trader-Eye Review Log (Pre-Tier 3 Gate)

**Branch**: `feature/concept-engine`
**Instruments**: `MNQ` + `MES` (dual-pane replay, Learn mode, Density = `Normal`)
**Scope**: No new concepts, no rewrites. Only detector filters, HTF→LTF visibility hierarchy, label wording, density/deduplication, and mobile layout refinements justified by live Safari chart observations.
**Prerequisite Completed**: Daily-only Suspension Block correction (`6df0408`) — restricted Suspension Blocks strictly to `1D` candles, carried forward onto LTFs with dynamic `"Daily Suspension Block, Nd old"` age labels, zero-lookahead tests, updated `CONCEPT_CATALOG.md`, `DETECTION_SPEC.md`, `mentor-knowledge.ts`, and `reactions.ts`.

---

## Summary of Replayed Days

| Day | Date | Market Character | Views Checked | Round 1 Findings | Post-Fix Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Day 1** | `Tue Dec 1, 2026` | Pre-open + NY Open (`09:40 ET`) | `1D`, `4h`, `1m`, Concepts menu, Practice bar | 5 findings (z-index, HTF leakage, `x=0` stubs, `1M` chop, truncated notes) | Fixed (`66c1ce5`, `4fcf6d6`) |
| **Day 2** | `Wed Dec 2, 2026` | Clear NY 9:30 Reaction (`09:30–09:46 ET`) | `1m` dual-pane (`MNQ` + `MES`) | 3 findings (stacked boxes, invisible-OB note, truncated IFVG note) | Fixed (`66c1ce5`, `4fcf6d6`) |
| **Day 3** | `Thu Dec 3, 2026` | Bullish Trend Day (+260 pts, `09:35 ET`) | `1m` dual-pane (`MNQ` + `MES`) | 3 findings (truncated FPFVG note, stacked boxes on RTH ORG, bottom `09:30 Open` clipped) | Fixed (`66c1ce5`, `4fcf6d6`) |
| **Day 4** | `Fri Dec 4, 2026` | Choppy Range / Seek & Destroy (`09:35–09:59 ET`) | `1D`, `4h`, `1m`, **`390px` narrow viewport** | 4 findings (whipsaw `1M` boxes, IFVG spam, mobile BUY/SELL overlap, culled-OB note) | **Re-verified clean** (`66c1ce5` + `4fcf6d6`) |
| **Day 5** | `Mon Dec 7, 2026` | Sharp NY 9:30 Flush & FPFVG Reaction (`09:30–09:40 ET`) | `4h`, `1m` dual-pane (`MNQ` + `MES`) | **0 findings** (full clean replay day) | **Clean pass** |

---

## Round 1 Findings (Baseline Safari Replay)

### Finding 1 — `PracticeBar` overlapped the `Concepts` popover
- **Date / Time**: `Tue Dec 1, 2026 · 09:40 ET` (`1m`, Desktop)
- **Screenshot Ref**: Round 1 / Day 1 — `Concepts` menu open
- **What Was Seen**: The floating `PracticeBar` (`z-30`) rendered on top of the `Concepts` dropdown menu.
- **Mentor / UX Expectation**: Controls and menus must never collide with chart toolbars.
- **Fix (`66c1ce5`)**: Lowered `PracticeBar` from `z-30` to `z-10` in `src/components/backtesting/concept-engine/practice-bar.tsx`.

### Finding 2 — LTF concepts (`1M`/`5M`/`15M`, `RTH ORG`, `09:30 Open`) leaked upward onto `4h` and `1D` charts
- **Date / Time**: `Tue Dec 1, 2026 · 09:40 ET` (`4h` and `1D` views on `MNQ`)
- **Screenshot Ref**: Round 1 / Day 1 — `4h` & `1D` charts
- **What Was Seen**: `1M` Breakers, `1M` Mitigation Blocks, `Tue RTH ORG`, and intraday session clock bands appeared on `4h` and `1D` charts, clamping into unreadable slivers at `x=0`, evicting `1D` BISI/SIBI boxes from the density cap, and colliding with the `TV` watermark.
- **Mentor / UX Expectation**: Top-down analysis projects HTF PD arrays *downward* onto LTF charts; LTF intraday structures and session bands must never pollute `4h` or `1D` views.
- **Fix (`66c1ce5`)**: Added `chartTimeframe` prop (`chart.tsx` → `overlay-primitive.ts`) and `isConceptEligibleForChartTf()` enforcing strict HTF→LTF downward projection (`timeframeRank(concept) >= timeframeRank(chartTf)`, hiding intraday `rth_org` / `session_clock` on `>= 1h` charts).

### Finding 3 — Pre-open `1m` chop generated `1M MSS` ping-pong arrows and stacked `1M` Mitigation / Breaker boxes
- **Date / Time**: `Tue Dec 1` (`09:40 ET`), `Wed Dec 2` (`09:46 ET`), `Thu Dec 3` (`09:35 ET`), `Fri Dec 4` (`09:35–09:59 ET`)
- **Screenshot Ref**: Round 1 / Days 1–4 — `1m` dual-pane
- **What Was Seen**: Non-displacement 1m candle wicks/bodies flipping back and forth in tight ranges emitted rapid `1M MSS` arrows and 4–9 stacked `1M`/`15M` Mitigation and Breaker boxes on top of `RTH ORG` and each other.
- **Mentor / UX Expectation**: On `1m`/`5m`, only displacement-backed breaks count as meaningful MSS / Breakers / Mitigation Blocks; overlapping same-direction boxes at nearly identical price levels should not stack into mud.
- **Fix (`66c1ce5`)**:
  - `detectors/swings.ts`: Required `isDisplacement` for `1m`/`5m` visual `mss` markers.
  - `detectors/blocks.ts`: Required `mss.isDisplacement` for `1m`/`5m` Breaker and Mitigation Blocks; scaled priority (`15m+` Breaker `10`, `1m` Breaker `9`; `15m+` Mitigation `8`, `1m` Mitigation `6`).
  - `overlay-primitive.ts`: Added `>65%` vertical overlap deduplication for same-direction `blocks` boxes so the higher-priority/HTF box wins cleanly.

### Finding 4 — Reaction notes truncated, spammed `1M IFVG` inversions, and missed Breaker taps
- **Date / Time**: `Wed Dec 2` (`09:46 ET`), `Thu Dec 3` (`09:35 ET`), `Fri Dec 4` (`09:59 ET`)
- **Screenshot Ref**: Round 1 / Days 2–4 — `1m` dual-pane
- **What Was Seen**:
  - Long headlines like `"Price returned to Thu FPFVG, tapped its CE and ..."` truncated right before `"reversed"`.
  - Choppy 1m sessions spammed multiple regular `1M IFVG` inversion notes.
  - Textbook `15M Bull Breaker` bounce on `Wed Dec 2` (`27,300` exact bottom tick) had no Breaker reaction note.
- **Mentor / UX Expectation**: Short, crisp, full-sentence reaction notes at key PD array reactions (including Breaker Block taps/holds), zero truncation, and no 1m non-FPFVG inversion noise.
- **Fix (`66c1ce5`)**:
  - `reactions.ts`: Shortened headlines (e.g., `"Thu FPFVG CE tap — price reversed"`, `"Swept 4H SSL — reversed higher"`), added zero-lookahead Breaker Block tap & hold reactions (`"Tapped <label> — held"`), and suppressed regular `1m` non-FPFVG `ifvg` inversion notes (retaining `FPFVG` IFVGs and `5m+` HTF IFVGs).
  - `overlay-primitive.ts`: Capped `inversion` reaction notes to max 1 per pane.

### Finding 5 — Session clock labels (`09:30 Open`, `NY OR`) clipped behind the bottom Replay bar
- **Date / Time**: `Thu Dec 3, 2026 · 09:35 ET` (`1m`, Desktop)
- **Screenshot Ref**: Round 1 / Day 3 — `1m` dual-pane
- **What Was Seen**: Session clock captions drawn at the bottom of the pane collided with the floating Replay toolbar and `TV` watermark.
- **Mentor / UX Expectation**: Session markers should remain unobstructed throughout replay.
- **Fix (`66c1ce5`)**: Moved session clock captions to the top of each band, below the OHLC header and completely clear of the Replay bar.

### Finding 6 — `390px` narrow viewport reaction notes overlapped the BUY/SELL pills
- **Date / Time**: `Fri Dec 4, 2026 · 09:59 ET` (`1m`, `390 × 1366` Responsive Design Mode)
- **Screenshot Ref**: Round 1 / Day 4 — `390px` mobile view
- **What Was Seen**: Reaction note callouts placed near the top-left overlapped the BUY/SELL quick-order buttons on `390px` screens.
- **Mentor / UX Expectation**: Mobile charts must stay legible with zero overlap on order controls.
- **Fix (`66c1ce5`)**: Expanded top-left BUY/SELL clearance (`cy < 96 && px < 250`) and capped narrow-viewport reaction notes to 2 per pane.

---

## Round 2 Findings & Polish

### Finding 7 — Reaction notes occasionally pointed to culled / invisible `1M` Order Blocks
- **Date / Time**: `Fri Dec 4, 2026 · 09:59 ET` (`1m`, Desktop, post-`66c1ce5`)
- **Screenshot Ref**: Round 2 / Day 4 — `1m` dual-pane before `4fcf6d6`
- **What Was Seen**: After `66c1ce5`, `"Tapped 1M Bear OB MT — rejected"` appeared on both panes even though the underlying `1M Bear OB` box had been culled by the density cap / overlap deduplicator, leaving the dot pointing at empty space.
- **Mentor / UX Expectation**: Every chart-anchored reaction note must correspond to a concept visibly drawn on the current chart.
- **Fix (`4fcf6d6`)**: Filtered `recentNotes` in `overlay-primitive.ts` strictly to `drawnConceptIds.has(r.conceptId)`.

---

## Round 2 Final Verification (Post-`4fcf6d6`)

1. **Day 4 Re-Check (`Fri Dec 4, 2026 · 09:59 ET`)**:
   - **`1m` dual-pane**: Zero invisible-concept notes, zero truncated headlines, `09:30 Open` & `NY OR` cleanly at top, `"Tapped 15M Bear Breaker — held"`, `"Tapped 15M Bull Breaker — held"`, and `"Tapped 1M Bull Breaker — held"` anchored directly to their visible boxes.
   - **`4h` (`MNQ`)**: Zero `1M`/`5M`/`15M` leakage, zero `x=0` stubs, clean `1D SIBI`, `1D BISI`, `4H EQH`, `PDH`, `PDC`, `4H MSS ↑`, `4H EQL`, `1D EQL`.
   - **`1D` (`MNQ`)**: Zero intraday leakage, clean `1D EQH`, `1D ITH`, `PDH`, `PDC`, `1D MSS ↓`, `1D BISI`, `1D SIBI`, `1D EQL`, `1D ITL`, and two crisp CE reaction notes.
   - **`390px` narrow viewport**: Clean dual-pane vertical stack, zero BUY/SELL overlap, 1 crisp untruncated note (`"Tapped 1M Bull Breaker — held"`).
2. **Day 5 Full Clean Replay (`Mon Dec 7, 2026 · 09:30 → 09:40 ET`, `4h` + `1m`)**:
   - **`09:30:00 ET`**: Zero lookahead confirmed (`Mon FPFVG` not yet drawn on candle 1); `"Swept 4H SSL — reversed higher"` and Breaker tap notes cleanly anchored to visible boxes.
   - **`09:40:00 ET`**: `Mon FPFVG` formed cleanly after `09:30` Open on both `MNQ` and `MES`; `MNQ` logged `"Mon FPFVG CE tap — price reversed"` at the exact `09:36` candle; `MES` logged `"Mon FPFVG CE tap — price reversed"` and then flipped cleanly to `"Mon FPFVG IFVG"` on body close above distal edge; `4H Bull OB` + `1H Bull OB` framed the `7,245–7,248` bounce.
   - **`4h` (`MNQ`)**: Spotless HTF view (`1D EQH`, `4H ITH`, `PWH`, `PDH`, `4H MSS ↑`, `4H EQL`, `4H ITL`, `1D EQL`, `1D SIBI`, `1D BISI`).
   - **Findings on Day 5**: **0**.

---

## Automated Verification
- `npm run typecheck` — **PASS**
- `tests/backtesting/concept-engine.test.ts` (including Daily-only Suspension Block, Prefix Equivalence Zero-Lookahead suite, and Section 11 regression tests for non-displacement `1m` chop & Breaker tap zero-lookahead) — **PASS**

---

# Tier 3 Safari Check Loop (Steps C, D, E: ES vs NQ SMT, NY 9:30 Checklist & Trade Coach)

**Branch**: `feature/concept-engine`
**Commits Reviewed**: `0cf5bab` (Step C), `48dd427` (Step D), `82075ad` (Step E), plus fixes `4eef999` and `98e8dbe`
**Instruments**: `MNQ` + `MES` (dual-pane replay, `Normal` density) + `NQ` single-instrument fallback check

## Summary of Replayed Days (Tier 3)

| Day | Date | Scenario Covered | Checkpoints Reviewed | Findings | Post-Fix Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Day 1** | `Tue Dec 1, 2026` (`MNQ+MES`) | Settle window + `09:34+` scan + `5m SMT` | `09:32`, `09:33`, `09:36`, `09:41 ET` | 2 findings (right dock clipping, `1m SMT` label/note pileup) | **Fixed (`4eef999`) & verified** |
| **Day 2** | `Wed Dec 2, 2026` (`MNQ+MES`) | **HTF Conflict** (`1D` bearish vs `1H` bullish) + **Key-Level Fallback** (`Grade A`, Step 3 `FAIL`) + **Live Trade Coach & Closed Review** | `09:30`, `09:35`, `09:56`, `09:59 ET` (+ live `MNQ BUY` & close) | 2 findings (stale `138.6R`/`627.7R` distant target, cross-symbol `MNQ` vs `MES` trade coach comparison) | **Fixed (`98e8dbe`) & verified** (`Target 7440.50 (13.5R)`) |
| **Day 3** | `Thu Dec 3, 2026` (`MNQ+MES`) | **Key-Level Fallback** (`Grade A`, Step 3 `FAIL`, Step 4 `MET` via `Thu RTH ORG`) | `09:30`, `09:33`, `09:47 ET` | **0 findings** | **Clean pass** (`Target 27532.75 (12.2R)`) |
| **Day 4** | `Fri Dec 4, 2026` (`MNQ+MES`) | **`A++` Model Day** + **HTF Conflict** (`1D` bearish overrides `4H` bullish) + **After the move** + **`390px` narrow viewport** | `09:30`, `09:34`, `09:48`, `10:11 ET` + `390 × 1366` mobile | **0 findings** | **Clean pass** (`A++ Bearish Setup`, `Short MES @ 7365.25`, `Target 7328.00 (6.2R)`) |
| **Day 5** | `Mon Dec 7, 2026` (`NQ` single) | **No Valid Setup** + single-instrument graceful fallback (`"Load a second instrument to see SMT"`) | `09:30 ET` | **0 findings** | **Clean pass** (`NO SETUP`, Steps 3–6 `FAIL`) |

## Tier 3 Findings & Fixes

### Finding T3-1 — Right-edge clipping in desktop `NY 9:30 Checklist` dock
- **Date / Time**: `Tue Dec 1, 2026 · 09:32–09:41 ET` (`1m`, Desktop)
- **What Was Seen**: `NyOpenPanel` used `w-[308px]` inside `.tv-right-dock` (`276px`), clipping the right-aligned `MET`/`WAIT`/`SOON` status pills and `✕` button by ~30px.
- **Fix (`4eef999`)**: Updated `NyOpenPanel` desktop container to `w-full min-w-0` so it fills the `276px` dock cleanly with zero horizontal clipping.

### Finding T3-2 — Pre-open `1m SMT` label and reaction-note pileup
- **Date / Time**: `Tue Dec 1, 2026 · 09:33–09:41 ET` (`1m`, Desktop)
- **What Was Seen**: `"smt_divergence"` was in `ALWAYS_KEEP_TYPES` in `chart-pane.tsx`, causing 5–6 pre-market `1m SMT` lines and 3–4 overlapping SMT reaction note pills to cluster between `09:05` and `09:30`.
- **Fix (`4eef999`)**: Removed `"smt_divergence"` from unconditional `ALWAYS_KEEP_TYPES`; kept all HTF (`15m+`) SMTs always visible while capping `1m`/`5m` SMTs on the chart via the config-driven density preset (`bucketLimit1m`). `NyOpenPanel` continues evaluating the full uncapped `evaluateSmtSuite`.

### Finding T3-3 — Distant historical liquidity produced unrealistic `138.6R` / `627.7R` targets in Step 6
- **Date / Time**: `Wed Dec 2, 2026 · 09:56–09:59 ET` (`MNQ+MES`)
- **What Was Seen**: Step 6 selected `Math.max(...opposingLiquidity)`, pulling a stale multi-week high `+2,700 pts` away (`30224.50`, `138.6R`) on `MNQ` and `7897.75` (`627.7R`) on `MES`.
- **Fix (`98e8dbe`)**: Updated `ny-open-checklist.ts` to select the nearest opposing major liquidity pool within realistic intraday range (`[minRiskReward, 15R]`), projecting `minRiskReward` (`5R`) only when price is in open air beyond `15R`, and accurately failing Step 6 when nearer liquidity caps room below `5R`. Re-verified on `Wed Dec 2 @ 09:59 ET` (`Target 7440.50 (13.5R)` at visible `1H EQH`), `Thu Dec 3` (`12.2R`), and `Fri Dec 4` (`6.2R` / `5.0R`).

### Finding T3-4 — Cross-symbol price comparison in Step E Trade Coach & Closed Trade Review
- **Date / Time**: `Wed Dec 2, 2026 · 09:59 ET` (live `MNQ BUY` position while latest `1m SMT` switched model plan to `MES`)
- **What Was Seen**: `Live Coach` and `Trade Review` compared `MNQ` entry/exit prices (`~27,435`) against `MES` stop/partial prices (`~7,426`), showing bogus `✓` cleared partials and `-125.00R`.
- **Fix (`98e8dbe`)**: Guarded both `evaluateLiveTradeCoaching` and `evaluateClosedTradeReview` in `trade-coach.ts` with `sameSymbolPlan = plan && plan.recommendedSymbol === position.symbol ? plan : null`, preventing any cross-instrument price, stop, or partial comparison and explicitly noting when the model plan is on the peer instrument.

## Tier 3 Automated Verification
- `npm run typecheck` — **PASS**
- `tests/backtesting/concept-engine.test.ts` (Sections 1–14, including SMT zero-lookahead prefix equivalence, HTF conflict weighting, NY 9:30 checklist prefix equivalence, Path A `A++`, Path B key-level registry fallback, `"No valid setup"` failed steps, and Step E live coaching + post-trade review) — **PASS**

---

# Pre-Merge Hardening Pass Review Log

**Branch**: `feature/concept-engine`
**Hardening Commits**: `e2399af` (logic, config cap, Step 6 mentor rule, partial-exit review, regression & edge-case tests), `cfcb19d` (caching, per-TF HTF memoization, rAF overlay coalescing)

## 1. Day 4 Confirmation (`Fri Dec 4, 2026`, `MNQ + MES`)
- **Screenshots Reviewed**: `09:30:00 ET` (settle), `09:44:00 ET` (at divergence), `09:48:00 ET` (at entry / follow-through), `09:54:00 ET` (`Full` density high-speed replay), `15m` timeframe switch while checklist open, `Concepts` OFF V1 parity (`09:55:00 ET`), and `390 × 1366` mobile sheet.
- **Confirmed**: At `09:44:00 ET`, the checklist shows **`A++ Bearish Setup (MES)`** with **`HTF SMT Conflict: 1D bearish SMT overrides 4H bullish SMT (higher TF wins)`**, `Short MES (did not sweep) @ 7365.25`, `Stop 7371.25`, `Target 7328.00 (6.2R)`, and 4 suggested partials. By `09:48–09:50 ET`, MES dropped to `7328.00` (hitting the exact `6.2R` target).
- **Hardening Guard (`e2399af`)**: Added explicit `!conflictsWithHtfBias` guard in `ny-open-checklist.ts` (Step 3) so a `1m` SMT conflicting with either the winning HTF SMT direction OR Step 1 `htfBias` can **never** be graded `A++`. Added regression test (Section 15a).

## 2. Mentor-Rule Check on Step 6 (Partials When Nearer Liquidity < 5R)
- **Mentor Notes Verified**:
  - **2016 ICT Core Content — Month 02, Lecture 03 (`How To Make 10% Per Month`)** (`[01:58–03:33]`, `[08:46–09:02]`, `[12:28–13:02]`): Explicitly teaches taking setups and scaling partials ("Pay the Trader") at nearer liquidity pools (e.g., `3:1` just below `5m` buy stops to eliminate binary risk) while leaving a runner for HTF liquidity (`9R`/`15R`).
  - **2016 ICT Core Content — Month 02, Lecture 04 (`No Fear Of Losing`)** (`[01:51–02:04]`, `[04:57–07:23]`): `3:1` R:R provides a profitable initial foundation, while `5:1` is the optimal benchmark.
- **Change (`e2399af`)**: Exposed `maxIntradayTargetRR: 15` (`number | null`, `null` = no cap) and `limitedRoomMinRR: 1.5` in `config.ts`. Step 6 now marks **`Met with limited room (X.XR)`** (citing Month 02 Lec 03) when nearest opposing liquidity sits in `[1.5R, 5R)`, and fails only when room is `< 1.5R`.

## 3. Performance (Before vs. After)
- **Benchmark Workload**: 60 consecutive 1m replay ticks simulating `2x ChartPane (MNQ + MES) + NyOpenPanel` across full MTF stack (`1,600 1m + 400 5m + 300 15m + 240 1h + 120 4h + 60 1D` bars).
- **Before (`BEFORE_UNCACHED_3X`)**: `avg 42.47 ms/tick` cold / `25.22 ms/tick` warm (`p95 45.40 ms` cold / `27.07 ms` warm; `max 112.22 ms` cold / `51.13 ms` warm) — exceeded the `16.67 ms` 60fps frame budget by `1.5x–6.7x`.
- **Optimizations (`cfcb19d`)**:
  1. `src/lib/concept-engine/eval-cache.ts`: Bounded LRU snapshot cache (`evaluateConceptEngineCached`) + pair-symmetric SMT cache (`evaluateSmtSuiteCached`) eliminating 2x–3x redundant evaluations across dual panes and `NyOpenPanel`.
  2. `src/lib/concept-engine/engine.ts`: Lossless per-TF HTF memoization (`5m..1W`) keyed by exact bar fingerprint + completed bar count + replay day.
  3. `src/components/backtesting/concept-engine/overlay-primitive.ts`: `requestAnimationFrame` redraw coalescing during fast replay.
- **After (`AFTER_CACHED_PLUS_HTF_MEMO`)**: **`avg 9.93 ms/tick`**, **`p95 11.71 ms`**, **`max 31.43 ms`** (initial warm-up tick) — **2.5x–4.3x faster** and comfortably inside the `16.67 ms` 60fps budget.
- **Live Safari Check**: Replayed `Fri Dec 4` in **`Full` density** at high speed with zero visible stutter.

## 4. V1 Parity, Safety & Edge Cases
- **Persistence Contract Diff**: `git diff backtest-engine-v1-stable..HEAD --stat -- src/lib/storage.ts src/lib/drive.ts src/lib/backtesting/store.ts src/lib/backtesting/persistence.ts` → **0 files changed**.
- **Live Safari V1 Parity (`Concepts` OFF)**: Zero concept overlays, zero SMT lines, `NY 9:30` hidden, classic dual-pane replay + order controls + Drive sync (`PUT /api/drive/backtests 200`, `PUT /api/drive/data 200 readBackConfirmed=true`) verified.
- **Automated Verification**: `npm run typecheck` **PASS**; all **13/13** test files in `tests/backtesting/*.test.ts` **PASS** (including Section 15 hardening tests for HTF-conflict `A++` guard, config `maxIntradayTargetRR` `15R` vs `null`, Step 6 `"Met with limited room"`, data gaps, half-session day, instrument/TF switching, backward/forward replay jumps, and multi-leg partial-exit closed trade review).

---

# Device Sync Milestones Review Log (`feature/device-sync-fixes`)

## Milestone M1 — Connection Lifecycle, Security Foundation & Dual-Pane Pairing
- **Day / Session Tested**: `Tue Dec 1, 2026` (`MNQ + MES` dual-pane replay, `1m` timeframe)
- **Safari Dual-Window Check**:
  - Host desktop Safari window (`http://localhost:3010/backtesting`) + second Safari window (`http://<LAN_IP>:3010/backtesting/remote`).
  - **QR Popover**: Confirmed paired header `MNQ + MES · 1m`, live status (`Waiting` → `Connected`), live 4h countdown (`Expires 3h 59m`), `Regenerate QR`, `Disconnect`, and copy-link button with zero clipping or overlap.
  - **Both Desktop Panes Preserved**: Confirmed connecting the remote device no longer hides `MNQ` or auto-expands `MES` on desktop; both `MNQ` and `MES` remain visible side-by-side.
  - **Live Step-Forward & Status**: Stepping forward from the remote (`09:42:00` → `09:43:00`, `27,193.25` → `27,232.00`) updated both host and remote in sync; host pill showed `MNQ + MES · 1m · Connected` and remote pill showed `MNQ · 1m 27,232.00 Connected MNQ + MES`.
  - **Revocation ("Disconnect device")**: Clicking `Disconnect device` on the host revoked the token in `19 ms` and immediately frosted the remote screen with `Session Disconnected — Disconnected by host`.
- **Measured Lag**:
  - **LAN SSE mode**: `POST /api/backtesting/sync` snapshot fanout measured `10–25 ms` + `60 ms` host publish debounce = **`~70–85 ms`** host-action-to-remote-update (well under the `300 ms` target). `GET init=1` measured `23 ms`; `DELETE` revoke measured `19 ms`.
  - **Vercel Poll mode (Admin Drive relay)**: `650 ms` host debounce + `950 ms` client poll + `1200 ms` host control poll + Admin Drive read/write latency (observed `4.0s–8.2s` for Drive PUTs on this network) = **`~1.6s–5.5s+`** end-to-end.
- **Security & Automated Tests**:
  - Every remote command carries `token`, unique `commandId`, and per-device `clientId`; server enforces allowlist, per-device sliding-window rate limit (`429`), and server + host `CommandDeduplicator`. Zero tokens logged.
  - `npm run typecheck`: **PASS**
  - All backtesting test suites including `tests/backtesting/device-sync.test.ts` (7/7 tests covering token/ID validation, expiry countdown, command allowlist, dedupe, per-device rate limit, multi-device peer pruning, and exponential backoff): **PASS**
- **Known M2/M3/M4 Items (Planned in Next Milestones)**:
  - Concept Engine layers, SMT lines, Reaction Notes, and NY 9:30 checklist do not render on the remote yet (M3).
  - Remote chart still sends full 450-bar snapshot and does not follow host pan/zoom yet (M2).
  - Remote controls are still the 4 basic replay buttons (M4).

## Milestone M2 — Live Sync, Incremental Deltas, Viewport Tracking & Slow Relay Investigation
- **Day / Session Tested**: `Tue Dec 1, 2026` (`MNQ + MES` dual-pane replay, `1m` and `5m`, `1×` and `20×` speed)
- **Slow Relay Investigation (No Switch Yet)**:
  - Audited `.env.local` (variable names only) and `package.json`. Documented full comparison of **Supabase Realtime (Broadcast + Presence)**, **Upstash Redis**, **Ably/Pusher**, and **Google Admin Drive** in `docs/concept-engine/DEVICE_SYNC_NOTES.md` (Section 5).
  - Recommended **Supabase Realtime (Broadcast + Presence)** because `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_RLS_JWT_PRIVATE_KEY`, and `SUPABASE_RLS_JWT_KEY_ID` are already configured in `.env.local`. No new dependency or paid service was added; Admin Drive remains the fallback relay pending approval.
- **Safari Dual-Window Check & Defect Fixed**:
  - **Defect Caught in Round 1 (450-Bar Rolling-Cap Viewport Drift)**: During a `20×` burst (`10:08` → `10:40`), the remote top-left pill and price line updated to `27,340.25` (matching host), but the chart canvas viewport froze at `10:08` (`27,273.75`) with 32 newly appended bars pushed off the right edge. Root cause: once `snap.candles` hit the 450-bar rolling cap, `series.update(...)` appended bars to `lightweight-charts`'s internal series (`450 → 482`), while `snap.candles.length` stayed `450`, pinning `mapHostViewportToRemote(vp, 450)` to index `449`.
  - **Fix (`remote/page.tsx`)**: Added `seriesBarCountRef` tracking the actual rendered bar count in `lightweight-charts` across `setData` and incremental `series.update` appends, passed `renderedCount` into `mapHostViewportToRemote`, and included `renderedCount` + `lastBarTime` in `vpKey`. Added rolling-cap regression assertion in `tests/backtesting/device-sync.test.ts`.
  - **Round 2 Re-Check (All Clean)**:
    - **Live `20×` Max-Speed Replay (`10:40` → `10:53` → `11:56`)**: Replayed 76 minutes past the 450-bar rolling cap; remote tracked every bar in view and matched host to the exact tick (`27,376.25` at `10:52`, `27,397.00` at `10:53`, `27,490.00` at `11:56`).
    - **Host Pan & Zoom Mirror**: Zoomed in and panned Host `MNQ` left to `10:20–11:40`; Remote mirrored the exact zoomed/panned window (`10:20–11:40`) automatically.
    - **One-Tap `Free Pan` / `Re-sync View`**: Clicked `Free Pan` on Remote (button turned yellow `Re-sync View`), dragged Remote independently to `09:40–10:55` while Host stayed at `10:20–11:40`, then tapped `Re-sync View` and confirmed Remote snapped right back to `10:20–11:40` with pill returning to green `Free Pan`.
    - **Step-Back Rewind & Zero-Lookahead**: Tapped Remote `Step back` 3× (`11:56` → `11:53`, `27,477.75`); both Host and Remote rewound cleanly with zero future bars.
    - **Timeframe Switch (`1m → 5m`)**: Switched Host to `5m`; Remote received full snapshot resync and framed `MNQ · 5m 27,477.75` cleanly.
    - **V1 Parity**: Confirmed `storage.ts`, `drive.ts`, and `store.ts` untouched; classic v1 replay works identically with `Concepts` OFF.
- **Measured Lag (Before M2 vs. After M2)**:
  - **LAN SSE**: Before M2 `~70–85 ms` (`60 ms` debounce + `10–25 ms` ~45 KB full POST) → After M2 **`~55–60 ms`** (`45 ms` debounce + `9–15 ms` median `11 ms` ~2 KB delta POST during `1×` and `20×` replay; well under `< 300 ms` target).
  - **Vercel Poll Mode (Admin Drive fallback)**: Before M2 `~1.6–5.5s+` (overlapping Drive PUTs of `4.0–8.2s` risked rate limits) → After M2 **`~2.5–6.0s`** end-to-end (single-flight coalescing prevents overlapping Drive writes and batches multiple ticks into 1 delta at exact host `replayTime`, but Admin Drive PUT itself remains `4.1–5.4s` until switched to a fast relay).
- **Automated Verification**:
  - `npm run typecheck`: **PASS**
  - All 14 `tests/backtesting/*.test.ts` suites (including 13/13 in `tests/backtesting/device-sync.test.ts` covering monotonic `seq`, incremental delta vs full triggers, missed-`seq` resync, slow-mode multi-tick batching, strict remote no-lookahead, and rolling-cap viewport mapping): **PASS**

## Milestone M2.5 — Supabase Realtime Cloud Relay, Automatic Drive Fallback & Security Audit
- **Day / Session Tested**: `Tue Dec 1, 2026` (`MNQ + MES` dual-pane replay, `5m`, forced Supabase transport via `EDGEBOOK_SYNC_STORE=supabase`)
- **Live Supabase Endpoint Discovery**:
  - Probed the project configured in `.env.local` (`rmhqyaucloyvcoqddnqe.supabase.co`) via both `@supabase/supabase-js` and `nslookup ... 8.8.8.8`: it currently returns **`NXDOMAIN`** globally (project is paused or deleted on Supabase). We did **not** touch the user's Supabase project.
  - Because the endpoint returned `CHANNEL_ERROR` (`transport failure`), Safari exercised the **live automatic fallback to Admin Drive (`mode: "poll"`) + `"Slow connection"` badge** end-to-end.
- **2 Real Bugs Caught & Fixed in Safari Round 1**:
  1. **Mid-session `supabase → poll` Drive fallback 404**: `shouldPersistToDrive()` in `route.ts` previously persisted the initial session JSON to Drive only when `process.env.VERCEL` was set, so forcing `EDGEBOOK_SYNC_STORE=supabase` locally caused fallback Drive polls to receive `not_found`. **Fix**: Persist initial Drive seed for both `poll` and `supabase` modes when Admin Drive is configured, and auto-seed on `forcePoll` fallback snapshots if the token is valid and unrevoked.
  2. **QR Popover status truncation with `"Slow connection"` pill**: Placing `"Slow connection"` inline next to `"Disconnected"` + `"Expires 3h 59m"` in the `268px` popover truncated `"Disconnected"` to `"Disc..."`. **Fix**: Moved `"Slow connection · Drive fallback active"` to its own dedicated amber banner row below the Status & Expiry row in `qr-sync-popover.tsx`, and kept `hostStatus` as `"waiting"` during fallback transition.
- **Round 2 Safari Verification (Clean)**:
  - **Automatic Fallback & Visible `"Slow connection"`**: Both Host pill (`MNQ + MES · 5m · Connected [Slow connection]`) and Remote pill (`MNQ · 5m 27,477.75 Connected [Slow connection] MNQ + MES`) connected cleanly at the exact same replay moment (`Dec 1, 2026 11:53:00 UTC-5`, `27,477.75`), zero lookahead, zero flicker.
  - **Remote Control Round-Trip**: Stepping forward from Remote advanced Host cleanly to `11:54:00 UTC-5` (`MNQ 27,504.00`, `MES 7,418.25`).
  - **Host Revocation (`Disconnect`)**: Clicking `Disconnect` on Host immediately frosted Remote with `Session Disconnected — Session not found — scan a new QR on desktop`.
- **Bundle & Secret Security Verification**:
  - `grep` across `src/` confirmed `SUPABASE_RLS_JWT_PRIVATE_KEY` and `SUPABASE_RLS_JWT_KEY_ID` appear exclusively in `src/lib/server/supabase-sync-auth.ts`, imported only by `src/app/api/backtesting/sync/route.ts`.
  - Production build (`BROWSERSLIST="defaults" npm run build`) succeeded and `grep` across `.next/static/` returned **`0 matches`** (`BUNDLE_AUDIT_CLEAN`).
- **Automated Verification**:
  - `npm run typecheck`: **PASS**
  - All 14 `tests/backtesting/*.test.ts` suites (including 17/17 in `tests/backtesting/device-sync.test.ts` covering ES256 JWT scope/tamper/expiry/4h-cap, `SyncMessageBudget`, Presence peer counting, `SupabaseRealtimeAdapter` Broadcast/Presence/dedupe/allowlist/revocation/`CHANNEL_ERROR` → Drive fallback): **PASS**
  - `storage.ts`, `drive.ts`, `store.ts`, `persistence.ts`: **0 lines changed**.




---

## M3: Concept Engine on the Remote — Safari LAN SSE Check Loop (2026-12-13)

- **Branch / Transport**: `feature/device-sync-fixes` · LAN SSE (`http://192.168.29.206:3010/backtesting/remote?t=...`)
- **Instruments / Session**: `MNQ + MES` (`Dec 1, 2026`, NY 9:30 Open + HTF SMT Conflict `1D bearish SMT overrides 15m bullish SMT`, Grade A Key-Level Bearish on MES)
- **Measured M3 Payloads (660 1m bars, 60 ticks `09:25–10:25 ET`)**:
  - **Normal density**: Initial snapshot **24.4 KB** (`42` concepts, `13` reactions + NY 9:30 checklist); true per-id/status delta avg **1.59 KB**, max **7.27 KB** (**94.4% smaller** than 28.5 KB full resend).
  - **Full density**: Initial snapshot **36.4 KB** (`60` concepts, `25` reactions + NY 9:30 checklist); true per-id/status delta avg **1.29 KB**, max **7.01 KB** (**96.5% smaller** than 36.5 KB full resend).
  - **Concepts OFF**: **0 B** concept payload (`conceptOverlay` and `conceptDelta` omitted on both full and delta snapshots).
  - **LAN SSE Latency**: Control round-trip **13–26 ms** (`POST /api/backtesting/sync 200`), snapshot delivery **< 50 ms**.
- **Defects Caught in Safari & Fixed**:
  1. **Defect #1 (5m/HTF Concept Eviction by 1m Concepts)**: On `MNQ · 5m`, `buildConceptOverlayForSync` did not filter by `chartTimeframe` before slicing to `SYNC_MAX_CONCEPTS = 60`, so `1m` concepts (hidden by `ConceptOverlayPrimitive` on `5m`) consumed the 60-concept cap and evicted `5m` concepts (`5m SMT`, `5M SIBI`, `5M EQL`). **Fix**: Added `isConceptEligibleForChartTf` in `filterConceptsForDisplay` (`src/lib/backtesting/sync-concepts.ts`) and passed `chartTimeframe: tf` from `session/page.tsx`. Added regression test in `tests/backtesting/device-sync.test.ts`.
  2. **Defect #2 (Prior-Day Anchor Eviction of Current-Session Concepts)**: `ALWAYS_KEEP_TYPES` bypassed `visibleWindow` pruning and had higher static `priority` than `5m SMT` / `5M SIBI` / `5M EQL`, so historical session/PDH/PDL anchors from earlier days still filled the 60-concept cap and hid live `5m SMT` and `5M SIBI` on Remote. **Fix**: Applied `visibleWindow` overlap filtering uniformly (active `endTime === null` levels still pass) and prioritized current-session (`last 18h`) + SMT concepts over older-day anchors before `.slice(0, SYNC_MAX_CONCEPTS)`. **Re-verified in Safari**: Remote `MNQ · 5m` now matches Host 1:1 (`09:30 Open`, `NY OR`, all `5m SMT` and `15m SMT` slope lines, `5M SIBI`, `15M MSS ↑`, `5M MSS ↑/↓`, `5M EQL`, and all 3 Reaction Notes).
- **Interactions Verified in Safari (Side-by-Side Host + Remote)**:
  - **NY 9:30 Checklist Drawer (`A` pill)**: Matched Host 1:1 (`Grade A Key-Level Bearish (MES)`, amber HTF SMT Conflict banner, Steps 1–6 statuses and reasons).
  - **Click-to-Learn Bottom Sheet**: Tapped `5m SMT` on Remote chart → opened touch-friendly bottom sheet with drag handle, mentor definition, lecture citation (`Core Content Month 5 & Month 10 · Intermarket SMT Divergence`), observed reaction, and `Show me another example (8)`.
  - **Local Density & Layers Override Sheet (`Layers` pill)**: Switched Remote to `Minimal` + `FVGs OFF` + `Reaction Notes OFF` → Remote updated immediately with `LOCAL` badge & `Match Host` button while Host stayed untouched on `Normal` density; `Match Host` restored full parity cleanly.
  - **Practice Mode + `Reveal & Compare`**: Switching Host to Practice redacted concepts/checklist on Remote (`PRAC` badge + `Reveal & Compare` button); tapping `Reveal & Compare` on Remote revealed BOTH Remote and Host simultaneously.
  - **20× Live Playback + Pause + Rewind**: Verified smooth live delta streaming and step-back resync across Host and Remote.

---

## M4: Remote Controls + Safe Order Execution — Safari LAN SSE Check Loop (2026-12-13)

- **Branch / Transport**: `feature/device-sync-fixes` · LAN SSE (`http://localhost:3010/backtesting/remote?t=...` paired with Host `MNQ + MES` on `Dec 1, 2026`)
- **Measured LAN Order Round-Trip Lag**:
  - `POST /api/backtesting/sync` command (`16–20 ms`) + Host `OrderEngine` execution & ACK/result `POST` (`13–14 ms`) = **`~30–33 ms` server-hop RTT** (`BUY 2 MNQ`: `20 + 13 = 33 ms`; `Partial Close 1 MNQ`: `19 + 14 = 33 ms`; `Full Close 1 MNQ`: `16 + 14 = 30 ms`).
  - Host `DELETE /api/backtesting/sync` revocation closed both host & client SSE streams immediately.
- **Part A & Part B Verified in Safari (Side-by-Side Host + Remote)**:
  - **Host `Allow orders from remote` Toggle**: Verified **OFF by default** on new QR pairings (`Orders disabled by host · READ-ONLY` banner on Remote); toggling ON immediately enabled `Buy` / `Sell` on Remote while `Partial` / `Close` stayed disabled at 0 open qty.
  - **Replay & Chart Controls**: Play/Pause, Step Forward/Back 1 candle, Speed cycle (`1×..20×`), Jump to Time (`09:35 ET`), Prev/Next Concept filter & jump, Timeframe switch (`1m ↔ 5m`), Dual-pane Instrument switch (`MNQ ↔ MES`), Concepts ON/OFF, Learn/Practice, Density, Layer toggles, NY 9:30 panel toggle.
  - **Concepts OFF V1 Parity**: Toggling `Concepts: OFF` from Remote stripped all concept overlays, SMT lines, and NY 9:30 panel on both Host and Remote, collapsed dock Row 2 cleanly to 7 columns, and sent 0 B concept payload.
  - **Order Confirm Sheet & Accidental-Tap Guard**: Single-tap and fast swipe across `Hold to Confirm BUY` did NOT submit and surfaced `"Hold button for 0.65s to confirm order"`. Deliberate 650ms hold (`pointer` or keyboard `Space`/`Enter`) submitted and filled `BUY 2 MNQ @ 27,180.50` / `27,178.75`, rendering `TP` / `Long 2` / `SL` price lines, `LONG 2 MNQ` position strip, `+0.0R · Coach` pill, and matching Host Live Trade Coach (`SL 27175.50 · Plan R:R 3.0R`).
  - **Stop-Out, Partial Close & Full Close**: Stepping forward 1 candle (`09:35 → 09:36`) triggered the real Host stop-loss (`-1.00R`) and surfaced matching `Post-Trade Review · Partial` on both devices; re-entering `BUY 2 MNQ`, executing `Partial Close 1 MNQ` (`Long 2 → Long 1`, `Partial` auto-disabled), and `Close 1 MNQ` (`0` open qty, `Post-Trade Review · Partial (+0.0R)` with `"Scaled out across 2 exits"`) stayed 100% in sync with Host Paper Trading balance.
  - **Disconnect / Revocation**: Clicking Disconnect on Host immediately revoked the session and closed both SSE streams.
- **Defects Caught in Safari & Fixed**:
  1. **Dual-pane instrument switch collapsed Host `MNQ + MES` into `MES + MES`**: Clicking `MES` on Remote previously overwrote Pane 1's symbol instead of switching `qrSession.paneId` to the existing `MES` pane. **Fix**: Added `availableInstruments` to `BacktestSyncSnapshot`, switched `qrPaneIdRef` / `qrSession.paneId` cleanly in `session/page.tsx` without tearing down SSE, and preserved both instruments in Remote's switcher. Re-verified clean in Safari.
  2. **390px bottom dock Row 2 overflow & faint concept-jump glyphs**: Fixed 8× `w-11` flex buttons (~400px) overflowed 390px and Unicode `⟨✦`/`✦⟩` glyphs were hard to read. **Fix**: Converted Row 2 to responsive `grid-cols-8` (`grid-cols-7` when Concepts OFF) with crisp SVG icons.
  3. **Keyboard accessibility on 650ms hold-to-confirm**: Added `onKeyDown` / `onKeyUp` (`Space`/`Enter`) + `onBlur` + focus-on-pointer-down to `RemoteOrderSheet` so keyboard/iPad users get the same 650ms deliberate-action guard.
- **Candid Mentor-Trader Critique & Remaining Edge Quirks**:
  - **Minor UX quirk on 2-contract Partial Close**: When `openPositionQty === 2`, both `25%` (`Math.round(0.5) = 1`) and `50%` (`Math.round(1) = 1`) map to `1` contract, so both quick-size chips highlight gold simultaneously (harmless, but deduping chips or disabling `25%`/`75%` when `qty < 4` would be cleaner).
  - **1-candle market fill & live-tick replay timing**: While replay is actively playing at `5×–20×`, `expectedReplayTime` / `expectedCandleIndex` can advance during the 650ms hold + network RTT, causing valid rejections (`"Chart moved on — confirm again at current price"`). That is intentional anti-stale safety, though on real mobile data over Supabase (`150–300 ms` RTT), traders should pause or stay at `1×` before placing remote orders.
  - **Not production-ready yet**: M4 was verified on **LAN SSE** only. Cloud production readiness requires repeating the same order, stale-rejection, dedupe, and revocation checks over **Supabase Realtime** once the signing key import is complete.

---

## M5: Per-Session SMT Feedback — Safari LAN SSE Check Loop (2026-12-13)

- **Branch / Transport**: `feature/device-sync-fixes` · LAN SSE (`http://localhost:3010/backtesting/session?id=bt_mxiwfdze_7u99nq` + separate Remote Safari window, `MNQ + MES`, `Dec 1, 2026`).
- **Unit Verification (`38/38` passing, `tsc --noEmit` 0 errors)**:
  - `tests/backtesting/smt-feedback.test.ts` proves all 6 hard guardrails: (1) detection & validity untouched, (2) prefix-equivalence zero lookahead with feedback ON, (3) HTF-conflicting setup never graded `A++`, (4) `DEFAULT_CONCEPT_ENGINE_CONFIG` & mentor rules untouched, (5) strictly bounded nudges & exact baseline on `Reset`, (6) strict per-session isolation (`Session A` never affects `Session B`), plus concrete before/after ranking, Practice redaction, Concepts OFF zero payload, and sync allowlist/delta propagation.
- **Safari Live Sync Checks Reviewed**:
  - **Before feedback (`MNQ 1h` & `1m`)**: Neutral SMT line strokes, no `"Encouraged by you"` badge, no profile strip on either Host or Remote.
  - **`"More like this"` on `1H SMT` (`MNQ/MES`) from Remote**: Clicked `1H SMT` slope line → Click-to-Learn bottom sheet → tapped `MNQ/MES` + `More like this` → instant sync to Host (`You encouraged: 1H SMT, MNQ/MES · Reset` strip, thicker `1H SMT` stroke + `"Encouraged by you"` label).
  - **`"Less like this"` on `1m SMT` from Host**: Clicked `1m SMT` line → Click-to-Learn popover → `Less like this` → strip updated to `You encouraged: 1H SMT, MNQ/MES · Less: 1m SMT` and `1m SMT` stroke softened without hiding.
  - **Host Reload Persistence**: Restarted dev server and reloaded Host (`bt_mxiwfdze_7u99nq`) → `You encouraged: 1H SMT, MNQ/MES` restored cleanly from `edgebook:smt-feedback:bt_mxiwfdze_7u99nq`.
- **Defects Caught in Safari & Fixed (Mentor-Trader Critique)**:
  1. **Pair nudge falsely stamped unrelated timeframes as `"Encouraged by you"`**: Encouraging `1H SMT + MNQ/MES` gave `pairNudge = +0.15`, which exceeded the emphasis threshold (`0.10`) on `1m`, `5m`, `4H`, and `1D` SMTs — cluttering the chart and making lower-TF SMTs look promoted when only `1H` was encouraged. **Fix**: Updated `computeSmtDisplayRank` in `src/lib/concept-engine/smt-feedback.ts` so when timeframe preferences exist, emphasis requires a matching timeframe nudge (pair nudge still assists ranking without bleeding `"Encouraged by you"` onto unrelated timeframes). Added regression assertion in `tests/backtesting/smt-feedback.test.ts` and re-verified on Host (`1m`/`5m` stayed neutral while `1H SMT, MNQ/MES` remained active).
  2. **Host `SmtFeedbackStrip` overlapped the MNQ OHLC header bar**: `top-2.5 left-1/2 -translate-x-1/2` covered `O/H/L/C` values. **Fix**: Moved to `bottom-9 left-14` in `chart-pane.tsx` (above time axis, right of TV watermark) — re-verified clean.
  3. **Remote `SmtFeedbackStrip` overlapped the time axis (`7:00`)**: **Fix**: Moved to `bottom-9 left-2.5` in `remote/page.tsx`.
  4. **Host compact reason chips looked borderless & duplicate heading on reaction row**: **Fix**: Added explicit pill borders/backgrounds in `smt-feedback-controls.tsx` and labeled reaction controls `"SMT Reaction Emphasis"` — re-verified crisp on Host.
- **Candid Remaining Notes**:
  - Live `Reset`, mid-session reconnect, Practice unrevealed, and Concepts OFF toggles for M5 were verified via unit tests (`38/38`) and code inspection; final interactive Safari re-tap on Remote after the `bottom-9` move plus all 6 Supabase cloud checks on mobile data remain before any production approval.

---

## Phase A: Lecture-Accuracy Rule Audit — 3-Real-Day Safari Visual Verification (2026-12-13)

- **Branch**: `feature/device-sync-fixes` · Local Next.js (`http://localhost:3010/backtesting/session?id=bt_mxiwfdze_7u99nq`)
- **Instruments / Days Checked**: `MNQ + MES` across **3 real trading days** (`Tue Dec 1`, `Wed Dec 2`, `Thu Dec 3, 2026`), covering `1m`, `15m`, and `1D` views in both `Normal` and `Full` density.
- **Audit Scope**: Visually verify every drawn box, midpoint line, wick anchor, session band, and NY 9:30 checklist step against the mentor rules in `docs/concept-engine/RULE_AUDIT.md`, specifically confirming all 6 Phase A detector fixes live on real market data.

| Day | Date & Times Checked | Views & Density | Verified Live on Chart | Visual Mismatches |
| :--- | :--- | :--- | :--- | :--- |
| **Day 1** | `Tue Dec 1, 2026` (`09:36–09:40 ET`) | `1m` dual-pane, `15m` MNQ, `1D` MNQ (`Normal`) | `5M Bull Breaker` (full single-candle wick-to-wick range), `5M Bear Mit` (single-candle body-only), `Tue RTH ORG` + 50% CE, `Tue FPFVG` CE tap + body-close flip to `Tue FPFVG IFVG` on MES, `1H Bull Mit`, exact wick-to-wick `1m`/`5m`/`15m`/`1H`/`1D` SMTs, `London L` / `1H EQL` / `15M EQL` / `1D EQH` / `PDL` / `1D EQL`, zero intraday leakage on `15m` & `1D`. | **0** |
| **Day 2** | `Wed Dec 2, 2026` (`09:30`, `10:40 ET`) | `1m` dual-pane (`Normal`) | `09:30` settle window zero-lookahead, `15M Bear Breaker` (full candle range), `15M Bull Mit` & `5M Bull Mit` (body-only), `Wed RTH ORG` + CE, `1D SIBI`, `15M`/`5M EQH`, `"Tapped 15M Bull Breaker — held"` (`27,300` exact bounce), and **Phase A Fix #6 live**: `NY 9:30 Checklist` Step 4 cleanly showed `FAIL` (`"Rejected — 1m bullish SMT conflicts with bearish HTF direction"`) instead of promoting a counter-trend Grade A setup. | **0** |
| **Day 3** | `Thu Dec 3, 2026` (`09:30`, `09:49 ET`) | `1m` dual-pane (`Normal` + `Full`) | `Normal`: `Thu FPFVG` + `"Thu FPFVG CE tap — price reversed"`, `Thu RTH ORG`, `1M`/`15M Bull Breaker`, `15M Bear Mit`, `5M Bull Mit`, exact wick-to-wick `1m`/`5m` SMTs, Step 4 HTF-conflict guard `FAIL`. `Full`: displacement-backed `4H Bull OB`, `1H Bull OB`, `5M Bear OB` (with dashed MT lines), `15M Void` (with 50% equilibrium line), `5M`/`15M`/`1H` BISI/SIBI with exact CE tap reactions. | **0** |

- **Result**: **0 visual/geometry mismatches** across all 3 real days. All 6 detector fixes (displacement-required OBs, full-range single-candle Breakers, body-only single-candle Mitigation Blocks, closed-bar VI & Liquidity Void, and Step 4 HTF-conflict guard) matched mentor rules on live candles.

---

## New Step — Part 1: Clean Chart First (Importance-Based Rendering) — Safari Check Loop (2026-12-13)

- **Branch / App**: `feature/device-sync-fixes` · Local Next.js (`http://localhost:3000/backtesting/session?id=bt_mxiwfdze_7u99nq`)
- **Instruments / Days Benchmarked**: `MNQ + MES` across **3 real trading days** from live LSE `NQ.F` / `ES.F` history:
  - `2026-09-15` (post-Sept 14 quarterly roll, EDT)
  - `2026-12-10` (EST)
  - `2026-12-11` (EST)
- **Before ("Show all") vs. After ("Clean" under `My Setup`) Object Counts** (`09:30 → 09:35 → 09:50 → 10:30 ET`):

| Real Day | Checkpoints (ET) | Show All Total | Clean Total | Non-SMT (Show All → Clean) | Clean Breakdown (`anchors` / `top-K above+below` / `SMT` / `5m non-SMT`) |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **2026-09-15** (post-roll, EDT) | `09:30 / 09:35 / 09:50 / 10:30` | `2,965 / 2,966 / 2,962 / 2,965` | `269 / 269 / 271 / 268` | `2,719 → 23` (**-99.2%**) | `14–15 anchors`, `3 above + 3 below`, `245–247 SMT` (~6–8 in 90m viewport), `0` 5m non-SMT |
| **2026-12-10** (EST) | `09:30 / 09:35 / 09:50 / 10:30` | `3,150 / 3,157 / 3,169 / 3,163` | `255 / 254 / 250 / 252` | `2,920 → 25` (**-99.1%**) | `14–16 anchors`, `3 above + 3 below`, `227–230 SMT` (~6–8 in 90m viewport), `0` 5m non-SMT |
| **2026-12-11** (EST) | `09:30 / 09:35 / 09:50 / 10:30` | `3,049 / 3,054 / 3,044 / 3,037` | `256 / 258 / 259 / 259` | `2,816 → 23` (**-99.2%**) | `14–15 anchors`, `3 above + 3 below`, `233–236 SMT` (~6–8 in 90m viewport), `0` 5m non-SMT |

- **Screenshots Captured & Reviewed (`docs/concept-engine/screenshots/`)**:
  1. `part1-showall-dark.png` (before: Show All dark — heavy visual clutter across both panes)
  2. `part1-clean-dark.png` (initial Clean dark — caught 2 visual issues)
  3. `part1-clean-dark-polished.png` (after polish: Clean dark — crisp HTF hierarchy, unobstructed candles)
  4. `part1-clean-light.png` (after polish: Clean light — high contrast, crisp pills and RTH ORG fibs)
  5. `part1-concepts-off.png` (Concepts OFF — 100% untouched v1 parity)
- **Visual Issues Caught in Safari & Fixed (`overlay-primitive.ts`)**:
  1. **1m SMT pill clutter starved HTF box labels**: All SMT lines stay visible until deleted, but labeling all 8 historical pre-open 1m SMTs in the viewport crowded MES candles and pushed `1H Bear OB` / `1H IFVG` / `4H IFVG` labels off the collision budget. **Fix**: Kept every SMT wick line drawn (`smtLimit = Infinity`), capped `1m`/`5m` SMT pill labels in Clean mode to the 3 most relevant (while always labeling HTF `15m+`, selected, and encouraged SMTs), and boosted HTF box/anchor label priority (`+6`).
  2. **3 reaction notes stacked over center candles**: In Clean mode, 3 callout pills occasionally bridged across active NY open candles. **Fix**: Capped Clean-mode reaction notes to `2` on desktop (`1` on mobile).
- **Verified Rules & Persistence**:
  - `Clean | All` one-tap toggle in top toolbar + `Profile` (`My Setup | Lecture`) and `Chart View` (`Clean | Show all`) in Concepts menu persist across full page reload (`Cmd+R`) per device via `localStorage`.
  - RTH ORG gap renders exact mentor fibs (`0`, `0.25`, `0.5 CE`, `0.75`, `1`).
  - `5m` non-SMT objects hidden by default (`0` rendered); SMT in `1m+` stays visible always; `1st Presented FVG` renders only when qualified and nearby.
  - `npm run typecheck && npm run test` — **PASS** (`0` errors, including new `tests/concept-engine/importance.test.ts` with prefix-equivalence zero-lookahead tests).
  - Storage contracts (`storage.ts`, `drive.ts`, `store.ts`, `persistence.ts`) — **0 lines changed**.

---

## New Step — Item 1 (SMT Clutter Fix) + Part 2 (Auto-Marked Editable Tools) — Safari Check Loop (2026-12-13)

- **Branch / App**: `feature/device-sync-fixes` · Local Next.js (`http://localhost:3000/backtesting/session?id=bt_mxiwfdze_7u99nq`)
- **Instruments / Days Benchmarked**: `MNQ + MES` across the same **3 real trading days** from live LSE `NQ.F` / `ES.F` history (`2026-09-15` post-roll EDT, `2026-12-10` EST, `2026-12-11` EST) + live Safari checks on `Thu Dec 3` and `Fri Dec 4, 2026`.

### Item 1 — SMT Counts Before vs. After (`09:30 → 09:35 → 09:50 → 10:30 ET`)

| Real Day | Checkpoint (ET) | Show All Total | Clean Total | SMT Before → After | Reduction | Signals Log (Hidden SMTs) | Clean SMT Breakdown (`byTf`) | Virtual Auto-Marks |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- | :---: |
| **2026-09-15** (post-roll, EDT) | `09:30` | `1,373` | `28` | `269 → 3` | **-98.9%** | `266` | `1h: 1, 15m: 2` | `13` |
| **2026-09-15** (post-roll, EDT) | `09:35` | `1,378` | `28` | `269 → 3` | **-98.9%** | `266` | `1h: 1, 15m: 2` | `13` |
| **2026-09-15** (post-roll, EDT) | `09:50` | `1,388` | `31` | `272 → 6` | **-97.8%** | `266` | `1h: 1, 15m: 2, 5m: 1, 1m: 2` | `14` |
| **2026-09-15** (post-roll, EDT) | `10:30` | `1,423` | `33` | `275 → 8` | **-97.1%** | `267` | `1h: 1, 15m: 2, 1m: 5` | `14` |
| **2026-12-10** (EST) | `09:30–10:30` | `2,896` | `35` | `571 → 10` | **-98.2%** | `561` | `4h: 2, 1h: 3, 15m: 5` | `17` |
| **2026-12-11** (EST) | `09:30–10:30` | `2,962–2,964` | `28` | `566 → 7` | **-98.8%** | `559` | `4h: 3, 1h: 3, 15m: 1` | `12` |

*(Raw divergences without a post-09:35 precondition and earlier-session SMTs are never deleted — they are logged in the collapsible **Signals Log** in `NY 9:30 Checklist` and remain visible in **Show All**.)*

### Part 2 — Screenshots Captured & Reviewed (`docs/concept-engine/screenshots/`)
1. `part2-clean-dark.png` — Polished Dark theme (`Thu Dec 3, 09:49 ET`, `MNQ + MES`): calm HTF opacity hierarchy, RTH ORG exact fibs (`0, 0.25, 0.5 CE, 0.75, 1`), only valid post-09:35 `1m SMT`s drawn, `Signals Log (223)` collapsed.
2. `part2-menu-signals-log.png` — Expanded `Signals Log (223)` showing filtered pre-09:35 / stale SMTs with reasons + `Concepts` menu showing `AUTO-MARK TOOLS` per-type switches (`Liquidity`, `HTF OBs`, `HTF FVGs`, `1st FVG`, `RTH ORG`, `IFVG`), `Re-mark all`, and `Clear auto-marks`.
3. `part2-adopt-delete-reload.png` — Live persistence proof after full reload (`Cmd+R`): adopted `4H Bear Breaker` (dragged to `10:04`) survived as a user `Rectangle` drawing, while deleted `4H Bear OB` stayed permanently hidden across `Clean/All`, density changes, rewind/forward, and full reload.
4. `part2-clean-light.png` — Light theme (`Fri Dec 4, 15:59 ET`, `MNQ + MES`): crisp virtual HTF zones (`1D BISI`, `4H IFVG`, `1M IFVG`, `1H SSL`), readable `1m SMT` pills, unobstructed candles.
5. `part2-concepts-off.png` — `Concepts OFF`: 100% untouched v1 parity (zero virtual auto-marks, zero SMTs, `NY 9:30` hidden).
6. `part2-mobile-390.png` — `390px` mobile Responsive Design Mode: clean top `Clean | All` pill, readable candles + HTF zones, unobstructed `NY 9:30 Checklist (A++)` sheet.

### Issues Caught in Safari & Fixed
1. **Loud borders & duplicate text labels on virtual auto-marked rectangles**: Initial virtual drawings painted at `globalAlpha = 1.0` with `lineWidth: 1.5–2` and rendered both `render.ts` raw text and `drawPill`. **Fix**: Added timeframe-scaled calm opacity (`1W/1D: 0.62`, `4h: 0.52`, `1h: 0.44`, `15m: 0.36`, `faded: 0.26`) and refined line widths/fill opacities in `auto-mark.ts` & `drawings/primitive.ts`, suppressing raw `render.ts` text on virtual items so only the collision-avoided pill renders. Re-verified clean in Dark & Light themes.
2. **Duplicate `stableId` concept leaked through `Clear auto-marks`**: In `buildVirtualAutoDrawings`, duplicate concepts sharing a `stableId` hit `continue` before `handledConceptIds.add(c.id)`, leaving one `1H IFVG` visible when `Clear auto-marks` was clicked. **Fix**: Added `handledConceptIds.add(c.id)` before `continue` in `src/lib/concept-engine/auto-mark.ts` so `Clear auto-marks` suppresses all virtual duplicates while leaving adopted user drawings untouched.

### Verification Summary
- **Delete + Reload + Rewind/Forward + Density + Clean/All**: Verified live in Safari (`4H Bear OB` deleted -> never returned) and by unit tests (`tests/concept-engine/auto-mark.test.ts`).
- **Edit / Adopt + Reload**: Verified live in Safari (`4H Bear Breaker` dragged to `10:04` -> converted from `AUTO` to normal `Rectangle` drawing, survived full reload and `Clear auto-marks`).
- **Zero Lookahead + Day Prep on Jump**: Jumped forward to `Fri Dec 4 09:30 ET` -> instant Day Prep HTF context with zero future items; prefix-equivalence tests pass.
- **High-Speed Full-Density Replay**: Ran `10x` Instant replay in `Full` density across the entire `Fri Dec 4` session (`09:30 → 15:59 ET`) smoothly with zero jank.
- **Automated Tests & Protected Storage**: `npm run typecheck` (**0 errors**), `npm run test` (**all suites pass**, including `tests/concept-engine/importance.test.ts` and `tests/concept-engine/auto-mark.test.ts`), and **0 changes** to protected files (`drive.ts`, `authed-drive.ts`, `admin-drive.ts`, `storage.ts`, `store.ts`, `persistence.ts`, `/api/drive/*`, Google auth routes). Drive sidecar persists IDs & switches only via `/api/backtesting/auto-mark` (`GET 200` confirmed in server logs).
