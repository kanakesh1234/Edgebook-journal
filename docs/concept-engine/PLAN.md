# Edgebook Concept Engine — Phased Implementation Plan

Branch: `feature/concept-engine` (branched from `backtest-engine-v1-stable`).
Feature Flag: `conceptEngineEnabled` (keeps v1 backtesting 100% intact and reachable at all times).

## Phase 0: Protect Current Version
- [x] Inspect git status and recent commits
- [x] Commit v1 checkpoint (`6e7548c`)
- [x] Create `backtest-engine-v1-stable` tag and `backup/backtest-engine-v1` branch
- [x] Push `main`, backup branch, and tag to origin
- [x] Create local zip backup excluding `node_modules`
- [x] Verify live production backtesting engine in Safari
- [x] Create and switch to `feature/concept-engine` branch

## Phase 1: Read & Understand (No Code Yet)
- [x] Map existing backtesting engine architecture (loader, clock, aggregator, order-engine, primitives, store, UI)
- [x] Read all 124 mentor `.md` lecture files across all 14 courses in full
- [x] Write `docs/concept-engine/CONCEPT_CATALOG.md`
- [x] Write `docs/concept-engine/SETUP_MODELS.md`
- [x] Write `docs/concept-engine/DETECTION_SPEC.md`
- [x] Write `docs/concept-engine/OPEN_QUESTIONS.md`
- [x] Write `docs/concept-engine/PLAN.md`
- [x] **GATE**: User reviews Phase 1 plan, approves build order, and answers `OPEN_QUESTIONS.md`

## Phase 2: The Concept Engine (`src/lib/concept-engine/`)
*Pure, deterministic, strictly zero-lookahead TypeScript library — zero React/DOM dependencies.*

### Milestone 2.1: Core Types, Fixture Harness & No-Lookahead Invariant Suite
- [x] Create `src/lib/concept-engine/types.ts` (`ConceptObject`, `ReactionEvent`, `ConceptFilter`, `EngineSnapshot`)
- [x] Build unit-test harness with hand-crafted OHLCV fixtures
- [x] Implement Prefix Equivalence Property Test verifying zero lookahead across every detector

### Milestone 2.2: Tier 1 — High-Value Price-Only Detectors
- [x] Swing High/Low (STH/STL/ITH/ITL) + Displacement + MSS detector
- [x] Dealing Range (`50%` EQ, Premium/Discount, `62–79%` OTE)
- [x] Liquidity Pools: BSL/SSL, Equal Highs/Lows (EQH/EQL), PDH/PDL, PWH/PWL, Session H/L, NY H/L, Midnight Open, RTH ORG Gap, PDC (per confirmed answers)
- [x] Fair Value Gaps (BISI/SIBI) + Consequent Encroachment (`50%`) + Inversion FVG (`IFVG`) + FPFVG (qualified vs faded unqualified; Reflected FPFVG flagged & skipped)
- [x] Order Blocks (1D/4H/1H/15m/5m/1m) + Mean Threshold (`50%` body)
- [x] Breaker Blocks & Mitigation Blocks (with 7-tier precedence)
- [x] Carry-forward manager with dynamic trading-day age labels (`"Mon FPFVG, 3d old"`)

### Milestone 2.3: Trimmed Tier 2 — Imbalances, Suspension Blocks, Session Clocks & Config Density
- [x] Config-driven Density presets (`Minimal` / `Normal` / `Full`) in `config.ts` and exposed in Concepts menu (zero hardcoded clutter caps)
- [x] Volume Imbalances, Liquidity Voids, and **Daily-only** Suspension Blocks (Daily candle/1–2 day cluster between lower void & upper void, zero lookahead after Daily close, carried forward onto LTFs with dynamic age label `"Daily Suspension Block, Nd old"`, 50% reaction logging, Daily body-close invalidation)
- [x] Index Futures session clocks (NY `09:30` open, `09:30–09:33` settle window, `09:30–10:30` opening range, `AM` / `Lunch` / `PM` ET)
- [ ] Deferred for later: Rejection / Propulsion / Vacuum blocks, FX Killzones / CBDR, and IPDA 20/40/60d ranges

### Milestone 2.3b: Correction & Trader-Eye Review Loop (Before Tier 3)
- [x] Restrict Suspension Block detection to Daily (`1D`) only + carry-forward age labels + tests + docs (`6df0408`)
- [x] Replay >= 4 real days in Safari (`MNQ + MES`, including trend day, range day, clear NY 9:30 reaction day, and `390px` mobile check) and log every finding in `docs/concept-engine/REVIEW_LOG.md`
- [x] Apply small, tested visual/detector refinements (`66c1ce5`, `4fcf6d6`) until a full replay day has no findings (`Mon Dec 7, 2026` — 0 findings); log unclear mentor rules in `docs/concept-engine/OPEN_QUESTIONS.md`
- [x] **GATE**: User approved review loop (`1m` Mitigation Full-only, config-driven NY key-level registry, Reflected FPFVG skipped)

### Milestone 2.4: Tier 3 — Dual-Instrument ES vs. NQ SMT & Reaction Synthesizer
- [x] Dual-instrument `ES`/`MES` vs `NQ`/`MNQ` (and `YM`/`RTY`) multi-TF (`1m/5m/15m/1h/4h/1D`) SMT divergence detector with config-driven TF weighting, recency/proximity scoring, HTF conflict resolution, and single-instrument fallback (`0cf5bab`)
- [x] Exact-moment `ReactionEvent` synthesizer including SMT confirmation notes & Click-to-Learn SMT mentor citation (`0cf5bab`)
- [x] All Phase 2 + Tier 3 unit tests green (including strict zero-lookahead prefix-equivalence tests)

## Phase 3: The Teaching Layer (`src/components/backtesting/concept-engine/`)
*Calm Apple-style Liquid Glass UI using Edgebook tokens; Safari-verified after every milestone.*

### Milestone 3.1: Chart Overlay Primitive & Toggle Panel
- [x] Build `ConceptOverlayPrimitive` (`ISeriesPrimitive<Time>`) layered below `DrawingsPrimitive`
- [x] Implement label collision avoidance + outline-forward clutter caps + legend clearance
- [x] Add clean, unobtrusive Concept Toggle Panel (by category + timeframe + `conceptEngineEnabled` flag)
- [x] **Safari Verification**: Replayed `MNQ` + `MES` live; fixed overlay washout, OHLC legend collision, and IFVG/RTH ORG anchor visibility; verified desktop, Concepts menu, v1 OFF parity, and `390px` narrow viewport

### Milestone 3.2: Teaching Layer First Slice — Reaction Notes, Click-to-Learn & Learn/Practice Modes
- [x] Chart-anchored plain-language Reaction Notes appearing strictly at the reaction moment (zero lookahead)
- [x] Clickable concept hit-testing → Liquid Glass explanation popover with mentor lecture/month citation + `"Show me another example"` past-instance jumper
- [x] Category layer toggles (`Liquidity & Levels`, `FVG / Imbalance`, `Order & Suspension Blocks`, `Structure & MSS`, `Time & Sessions`) + `Learn` / `Practice` mode switch (`Reveal & Compare`)
- [x] **Safari Verification**: Replayed 2 real days (`Dec 1` & `Dec 2, 2026` MNQ/MES), verified zero-lookahead before/during/after NY 9:30 reaction notes, Click-to-Learn + `"Show me another example"` jump, Practice Mode (`Reveal & Compare`), Density presets, and `390px` narrow viewport

### Milestone 3.3: Guided Live Checklist (NY Open Model)
- [x] Build Guided Setup Checklist desktop right-dock / compact mobile sheet for Model 1 (HTF bias, `09:30–09:33` settle countdown, `09:34+` `A++` HTF-backed SMT, config-driven Key-Level + SMT fallback, non-sweeper entry + limit option, stop beyond wick + `≥5R` target + suggested PD-array partials, explicit `No valid setup` state) (`48dd427`)
- [x] **Safari Verification**: Replayed 5 real days (`Dec 1, 2, 3, 4, 7` across `MNQ+MES` and single-instrument `NQ`), fixed dock clipping, `1m SMT` clutter, distant target cap, and cross-symbol coaching (`4eef999`, `98e8dbe`), verified `390px` mobile sheet
- [ ] Deferred: Dedicated Test mode scoring

### Milestone 3.4: Trade Management Coaching (Light), Post-Trade Review & Pre-Merge Hardening
- [x] Hook into `openPositions` for Light Live Trade Management Coaching (planned wick stop, suggested PD-array partials with reached checkmarks, live R & planned R:R, cross-symbol guard — zero changes to `storage.ts`/`drive.ts`/`store.ts` persistence) (`82075ad`, `98e8dbe`)
- [x] Post-Trade Short Review card on trade close including multi-leg partial exit aggregation (`82075ad`, `98e8dbe`, `e2399af`)
- [x] Pre-Merge Hardening Pass: config-driven `maxIntradayTargetRR` (`15R` / `null` no-cap), HTF-conflict `A++` guard + Day 4 confirmation, Step 6 `"Met with limited room"` (Month 02 Lec 03), LRU + symmetric SMT + HTF memoization + rAF coalescing (`42.47 ms` → `9.93 ms`), V1 parity & zero persistence diff, 6 edge-case unit tests, Safari check loop (`e2399af`, `cfcb19d`)
- [ ] Remaining for next phase (pending approval): Per-user Concept Mastery tracker, `RECOMMENDED_PLAN.md`, and deferred Tier 2 blocks/FX clocks/IPDA
- [ ] **GATE**: Present Pre-Merge Hardening report & Preview URL to user — **STOP** before any merge to `main` or production deploy
