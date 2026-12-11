# Feature Inventory — Plan & Record: Log Trade & Review

Complete inventory of every field, control, toggle, auto-calculation, validation, keyboard shortcut, default, data binding, and persisted key in the **Log trade** (`step === "trade"`) and **Review** (`step === "autopsy"`) steps of `PlanTradeFlow` (`src/components/journal/plan-trade-flow.tsx`), including features restored from git history (see `RESTORE.md`).

---

## 1. Log Trade Step (`step === "trade"`)

### 1.1 Header, Mode & Broker Sync
| Item | Control / Behavior | Default | Binding / Persistence |
|---|---|---|---|
| Title & context | `Log trade` + `{formatDateMedium(tradeDate)} · {finalInstrument}` | Today · `MNQ` | Display only |
| Entry mode toggle | `Manual` \| `Import` segmented control (`mode`) | `"manual"` | Hidden once `createdId` exists |
| Broker Sync button | Embedded-mode `Sync` button (`edgebook:request-tv-state`, `{ force: true, sessionId }`) | Shown when `embedded && mode === "manual" && !createdId` | Triggers live snapshot fill from **Vest Markets** or **TradingView** extension |
| Live Broker Sync Banner *(restored)* | Shows connected broker (`Vest Markets` / `TradingView`), fees, partial exits / hedges when snapshot arrives | Hidden when manual-only | `brokerSource`, `brokerTradeId`, `fees`, `partialExits`, `linkedHedges`, `realizedPnl`, `unrealizedPnl` |
| Macro News Strip | `CompactNewsStrip` grouped by time (`groupedTradeNews`), expandable popover listing events + forecast | Shown when `tradeDateHighImpactMacro.length > 0` | Read from `macroCalendar.events` |
| Win Odds Card | `WinOddsCard` | Shown only when `playbook.length === 0 && !createdId` | Computed from `draftPlan`, `entries`, `plans` |

### 1.2 Hero Result (Net P&L) & Direction
| Item | Control / Behavior | Default | Validation / Shortcut | Persisted Key |
|---|---|---|---|---|
| Net P&L input (`flow-pnl`) | Centered hero numeric input with currency symbol (`sym`), live comma formatting (`formatThousandsLive`), caret mapping (`mapCaretAfterCommas`), rAF tween on programmatic/sign changes | `""` (`$0` placeholder) | Required; `Numbers only` when non-finite; `-`/`−` toggles sign, `+` sets positive, `Enter` moves to Direction or Entry price; Backspace respects sign/currency prefix | `pnl` (rounded to 2 decimals) |
| P&L Sign toggle (`flow-pnl-sign`) | `Loss` \| `Profit` segmented control | `"profit"` (or `"loss"` if `pnl` starts with `-`) | Syncs `-` prefix on `pnl` | Reflected in `pnl` sign |
| Direction (`flow-direction-control`) | `Long` \| `Short` segmented control | `null` | Required; keyboard `L` / `S` when not in an input/textarea; pulses when Save attempted without direction | `direction` (`"long" \| "short"`) |
| Contradiction warning | Non-blocking inline note when `movePts` and `pnlValue` have opposite signs | Hidden unless mismatch | Pure warning (never blocks save) | None |

### 1.3 Execution Timing & Prices
| Item | Control / Behavior | Default | Auto-Calculation / Validation | Persisted Key |
|---|---|---|---|---|
| Entry price (`flow-entry-price`) | Decimal price input (`cleanPrice`, formatted to 2+ decimals on blur) | `""` | `Enter` moves to Exit price | `entryPrice` |
| Entry time (`flow-in`) | `TimeField` (NY time `HH:MM`) | `""` | `Enter` moves to Exit price | `entryTime` |
| Exit price (`flow-exit-price`) | Decimal price input (`cleanPrice`, formatted on blur) | `""` | Computes `movePts` (`+/-X pts`) and auto-infers `exitReason` & `exitLinkedStopId` on blur via `inferExitReason` | `exitPrice` |
| Exit time (`flow-out`) | `TimeField` (NY time `HH:MM`) | `""` | Validated by `isValidExitTime` (allows midnight crossing e.g. `23:57 -> 00:03`) | `exitTime` |
| Hold time | Auto-derived from `entryAt`/`closedAt` (`formatHoldDurationMs`) or `entryTime`/`exitTime` (`minutesBetween`); click to expand manual minute override (`flow-hold-min`) + `Reset` | Auto / `""` | Non-negative integer minutes (`0–9999`) | `holdDuration`, `holdMinutes` |

### 1.4 Risk Management — SL / TP & Trailing SL *(Restored to Visible)*
| Item | Control / Behavior | Default | Auto-Calculation / Validation | Persisted Key |
|---|---|---|---|---|
| Stop loss (`flow-sl`) | Decimal price input | `""` | Shows `riskPts` (`pts from entry`); validates side relative to entry (`levelNote`); records SL step on blur via `recordPriceAdjustment` | `stopLoss`, `initialStopLoss` |
| Take profit (`flow-tp`) | Decimal price input | `""` | Shows `rewardPts` (`pts from entry`); validates side relative to entry (`levelNote`) | `takeProfit` |
| Risk/Reward metrics (`levelStats`) | Live strip: `Risk (pts)`, `Reward (pts)`, `R : R (1 : X.X)`, `Realized (+/-X.XXR)` | Shown when Entry + SL/TP exist | Auto-calculated | `rr` (fallback if manual `rr` empty) |
| Trailing SL (`StopTrailInteractive`) | Interactive `SL1 → SL2 → SL3...` log; displays **adjustment count** (`trail.movedCount`: `"N moves"`) and net trailed points (`+/-X pts`); Initial → Final summary strip; `+ Trail SL2` / `+ SLn` inline price adder; middle-step collapse when > 4 steps; broker badge (`TV` / `Vest`) + NY timestamp + `fromPrice`; clickable per-step reason drawer with `STOP_REASON_OPTIONS` (`Moved to breakeven`, `Trailed behind structure`, `Locked in profit`, `Tightened out of fear`, `Widened stop for room`, `Other`) + free-text `note` | Always accessible in Risk section; auto-populated by Vest / TradingView `stopHistory` or manual edits | Auto-unfolds reason drawer when a new SL move lacks a reason | `stopAdjustments`, `initialStopLoss`, `review.execution.movedStop`, `review.execution.movedStopReason` |

### 1.5 Excursion & Exit — MFE / MAE (`PeakProfitLinkCard`)
| Item | Control / Behavior | Default | Auto-Calculation | Persisted Key |
|---|---|---|---|---|
| MFE (`maxProfit`) | Max favorable profit in account currency | `""` | Computes `capturePct` (`% kept`) and `gaveBack` (`Left $X`) | `maxProfit` |
| Peak price (`maxProfitPrice`) | Best favorable price reached | `""` | Populated manually or by extension | `maxProfitPrice`, `maxProfitAt` |
| MAE (`maxLoss`) | Max adverse drawdown in account currency | `""` | Populated manually or by extension | `maxLoss` |
| Worst price (`maxLossPrice`) | Worst adverse price reached | `""` | Populated manually or by extension | `maxLossPrice`, `maxLossAt` |
| Exit reason | 5 chips: `Hit TP`, `Trailed SL`, `Stop Loss`, `Breakeven`, `Manual close` | `null` (auto-inferred on exit blur or extension close) | Links to SL step when `trailed-sl` or `sl` | `exitReason` |
| Linked SL step | Pill selector for `SL1`, `SL2`, ... when `exitReason` is `trailed-sl` or `sl` | Last SL step | Links exit directly to trailed stop | `exitLinkedStopId` |
| Profit-left reason | Shown when `gaveBack > 0` or already set: `PROFIT_LEFT_REASON_OPTIONS` chips + free-text note | `null` / `""` | Writes combined reason to execution review | `profitLeftReasonKey`, `profitLeftReason`, `review.execution.exitedEarly`, `review.execution.exitedEarlyReason` |

### 1.6 Trade Details (Instrument, Size, Date, R Multiple)
| Item | Control / Behavior | Default | Validation / Behavior | Persisted Key |
|---|---|---|---|---|
| Instrument (`flow-instrument`) | Uppercase text input + recent-instrument quick-pick chips (`suggestedInstruments`, restored) | `"MNQ"` (or carried from daily plan) | Auto-uppercased | `instrument` |
| Quantity (`flow-qty`) | Numeric input + `-`/`+` `Stepper` | `"1"` | Required, must be `> 0`; min step `1` | `quantity` |
| Trade Date (`flow-date`) | Native date input (`max={todayKey()}`) | Today (`YYYY-MM-DD`) | Clamped to `<= todayKey()` on save | `date`, `planDate` |
| R multiple (`flow-rr`) | Manual decimal override | `""` (placeholder shows auto `realizedR`) | Overrides auto `realizedR` when provided | `rr` |

### 1.7 CSV Import Mode (`mode === "import"`)
| Item | Control / Behavior | Persisted Behavior |
|---|---|---|
| File picker | Hidden `<input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain">` + dropzone button | Parses via `parseTradesCsv` |
| Preview & error | Displays count, first 4 rows (`date · instrument`, signed `pnl`), `+N more`, `Change` button, or inline error | `createEntries` for all rows + links first row to `plan.id` |

### 1.8 Persistence, Draft Cache & Actions
- **Auto-cache**: Debounced 150ms save to `savePlanDraftCache(...)` (IndexedDB + localStorage) for offline safety; restored on modal reopen.
- **Draft menu (`...` in rail)**: `Reset draft` (2-tap confirm) clears cache & resets state.
- **Primary action**: `Save trade` (`⌘↵` / `Ctrl+Enter`). When invalid, triggers missing-field pulse & focuses first missing required field (`flow-pnl` or `flow-direction-control`). On success: saves daily plan (`saveDailyPlan`), learns bias config, saves/updates entry (`createEntry` / `updateEntry` with `incomplete: true`, `preTradeChecklist`, `brokerTradeId`, `brokerSource`, `fees`, `partialExits`, `linkedHedges`, `realizedPnl`, `unrealizedPnl`), clears draft cache & TV snapshot, posts `edgebook:trade-saved`, plays 420ms checkmark state, advances to `chart`.

---

## 2. Review Step (`step === "autopsy"`)

Uses `useAutopsy(createdId, open && createdId !== null)` — reads the live `JournalEntry` from the Zustand store so newly attached charts/videos are always reflected.

### 2.1 Header & Trade Facts Summary
| Item | Data Source | Behavior |
|---|---|---|
| Title & context subtitle | `resolveTradePlan(entry, plans, dailyPlans)` + `detectKillZoneFromTime(entry.entryTime)` | `Review` + `Plan · {Bias} · {KillZone}` |
| Hero P&L | `entry.pnl`, `a.currency` | Signed currency, semantic profit/loss color |
| Compact facts | `entry.direction`, `entry.instrument`, `entry.holdDuration`/`holdMinutes`, `entry.entryPrice`/`exitPrice`, `entry.stopAdjustments` trail summary | Concise fact strip |
| Excursion line | `entry.maxLoss`, `entry.maxProfit`, `computePeakCapture` | `MAE · MFE · % kept` when excursion > 0 |
| Daily Risk Meter | `RiskMeter` (`a.risk`, `compact`) | Shown when daily loss limit exists |

### 2.2 Core Judgment Inputs (Always Visible Upfront)
| Item | Control | Required | Binding / Persistence |
|---|---|---|---|
| Setup quality | 4-option grade selector (`A+`, `A`, `B`, `C`) | Yes | Immediately persists `setupQuality` via `saveTradeReview` and in final `submit()` |
| Followed plan? | Binary `Yes` \| `No` control | Yes | `review.outcome.followedPlan`, `reflection.followedSetup` / `followedRisk` |
| Feeling | 6 inline pills (`INLINE_FEELINGS`: Calm, Focused, Confident, Anxious, FOMO, Frustrated) + selected overflow pill + `More ···` popover (`OVERFLOW_FEELINGS`) | Yes | `review.psychology.emotionAfter` + boolean flags (`fomo`, `revenge`, `fearExit`, `makeItBack`) |

### 2.3 Progressive Autopsy Follow-ups
| Item | Trigger | Control | Required | Binding / Persistence |
|---|---|---|---|---|
| Good process? | `emotion !== ""` | Binary `Yes` \| `Not really` | Yes | `review.outcome.processVerdict` (`"a-plus"` / `"process-failure"`), `goodTradeDespiteLoss`, `badTradeDespiteWin` |
| AI Audit Suggestion | `a.audit && a.audit.key !== "none" && !a.auditDismissed` | Banner with `auditLabel`, `reason`, `Use` (`acceptAudit`) and `Dismiss` (`dismissAudit`) | Optional | Auto-populates mistake/category |
| Mistake | `goodProcess !== null` (folds into `AnswerList` once answered unless editing) | 9 preset pills (`No mistake`, `Entered early`, `Chased price`, `No setup`, `Moved stop`, `Closed early`, `Oversized`, `Revenge`, `Other`) | Yes | `review.followUp.mistake`, `mistakeCategory` |
| Custom mistake name (`autopsy-other`) | `mistake === "other"` | Text input (`maxLength={60}`) + `Continue` button (`Enter` confirms) | Yes when `other` | `review.followUp.mistakeOther` |
| Category picker | Clicking Category row in `AnswerList` or `TagPanel` | All `MISTAKE_CATEGORIES` pills + category hint | Optional override | `review.followUp.mistakeCategory`, `mistakeCategorySource` |
| Severity (Blunder level) | `mistake !== "" && mistake !== "none"` (folds into `AnswerList` once answered) | 3-level control: `Slip` (1), `Costly` (2), `Blunder` (3) + caption | Yes when mistake != `none` | `review.followUp.blunderLevel` (`0` when no mistake, `1–3` otherwise) |
| Answered summary (`AnswerList`) | Shown once Mistake (+ Severity) answered | Compact clickable rows for `Mistake`, `Category` (with `Sorting…` state), `Severity` to re-open editing | Interactive | Opens respective editor |
| What happened (`autopsy-note`) | Mistake != `none` and blunder answered | Textarea (`maxLength={400}`) | Yes when mistake != `none` | `review.followUp.mistakeNote` |
| Lesson (`autopsy-lesson`) | Mistake answered & (no mistake OR blunder answered) | Textarea (`maxLength={280}`) | Yes | `review.followUp.biggestMistake`, `reflection.lesson` |
| AI Tag Panel (`TagPanel`) | `!noMistake && mistake !== "" && (tagging || tagBusy)` | Shows AI tagging suggestions, mis-tap conflict, one-tap confirm (`pickTag`), dismiss (`dismissTags`), category picker trigger | Informational | `review.followUp.tags`, `review.followUp.tagging` |

### 2.4 Footer Actions & Shortcuts
- **Complete later** (`finishIncomplete`): Clears draft cache, keeps entry as `incomplete: true`, finishes flow (or posts `edgebook:finish-and-collapse` in embedded mode).
- **Finish** (`⌘↵` / `Ctrl+Enter`): Runs `autopsy.submit()` (runs AI tagger with 35s timeout + `auditTrade` + `saveTradeReview` clearing `incomplete: false`), flushes offline images, triggers silent Drive sync, navigates to `done` (or closes embed). Clicking while disabled highlights & scrolls to `autopsy.firstUnanswered`.

---

## 3. Removal Allow-List (ONLY These May Be Removed)
- `"Optional"` labels
- Helper / caveat filler text (e.g. `"Negative for a loss"`, `"Tap to set"`, `"Auto · tap to override"`, `"13h 34m since last"`, `"No chart"`, `"Add"`, `"1/6 rules"`)
- Explicitly removed items: Thought step (already removed); Setup Quality exists **only** in Review (never duplicated in Log trade).

**Everything else in this inventory must survive.**
