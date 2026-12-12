# Production Baseline Feature Inventory (`ce2537c`)

Baseline commit: `ce2537c` (`"Fix Pass Odds persistence and primary challenge integration"` — `main` / Vercel production).

---

## 1. Log Trade Step (`step === "trade"` in `src/components/journal/plan-trade-flow.tsx`)

### Mode & Live Sync Controls
| Control | Element / Component | Behavior & State | Saved Key / Effect |
|---|---|---|---|
| Entry mode switch | `Segmented` (`Manual` / `Import CSV`) | Toggles `mode` (`"manual"` \| `"import"`). Hidden once `createdId` exists. | Determines single-entry save vs. CSV bulk import (`createEntries`). |
| TradingView Sync button (embedded) | Button (`Sync`, `aria-label="Sync with TradingView"`) | Dispatches `edgebook:request-tv-state` with `{ force: true, sessionId }` via `postToEmbedHost`. | Hydrates live/closed TV snapshot into all execution fields, MFE/MAE, partials, hedges, and stop-trail history. |
| Win Odds Card (no playbook) | `<WinOddsCard />` | Shown when `playbook.length === 0 && !createdId`. | Read-only pre-trade odds context. |

### Manual Mode Fields & Progressive Reveals
| Section | Field / Control | ID / Component | Validation / Auto-Calc | Saved Key (`JournalEntry` / `EntryDraft`) |
|---|---|---|---|---|
| **Net P&L** | Net P&L input | `#flow-pnl` inside centered `rounded-[26px] border border-line bg-raised` card | `cleanNumber` (digits, `.`, `-`, `−` → `-`). Required; positive = `text-profit`, negative = `text-loss`. Helper: `"Negative for a loss"` / `"Numbers only — negative for a loss"`. Sets `pnlDone = true` when valid. | `pnl` (rounded to 2 decimals) |
| **Direction** | Long / Short toggle | `BinaryChoice` inside `<Reveal>` (appears once `pnlDone` or `direction !== null`) | Required (`"long"` \| `"short"`). | `direction` |
| **Entry & exit** | Entry price | `#flow-entry-price` in `TicketCard` (`bg-gradient-to-b from-gold-strong to-gold-deep`, `GlyphArrowIn`) | `cleanPrice` (up to 5 decimals). | `entryPrice` |
| | Entry time (NY) | `#flow-in` (`TimeField` inside Entry `TicketCard`) | Native `type="time"` + clear `×` button. | `entryTime` |
| | Exit price | `#flow-exit-price` in `TicketCard` (`bg-gradient-to-b from-[#8f99a8] to-[#667085]`, `GlyphArrowOut`) | `cleanPrice`. On blur, if `exitN !== null && !exitReason`, auto-infers `exitReason` & `exitLinkedStopId` via `inferExitReason`. | `exitPrice` |
| | Exit time (NY) | `#flow-out` (`TimeField` inside Exit `TicketCard`) | Native `type="time"` + clear `×` button. | `exitTime` |
| | Exit foot summary | Live calculated footer in Exit `TicketCard` | Shows `movePts` (`+`/`−` pts), `holdDurationLabel` (`exactHold` from `entryAt`/`closedAt` or `minutesBetween(entryTime, exitTime)`), and `exitReason` badge (`STOP LOSS` / `TRAILED SL` / `TAKE PROFIT` / `BREAKEVEN` / `MANUAL`). | `holdDuration`, `holdMinutes`, `exitReason`, `exitLinkedStopId` |
| | Major-impact news pills | Red-dot pills below Entry & Exit cards | Displays high-impact macro news for `tradeDate` (event name + time). | Plan `newsEvents` |
| | Expand SL/TP trigger | `+ Add stop loss & take profit` button | Sets `levelsOpen = true` (also auto-opens if any price/level/trail/MFE/MAE exists). | UI state (`levelsOpen`) |
| **Stop loss & take profit** (`levelsOpen`) | Stop loss price | `#flow-sl` in `TicketCard` (`bg-loss`, `GlyphStop`) | `cleanPrice`. Validates side vs. `entryN` (`levelNote`). Foot shows `riskPts` (`pts from entry`). On blur, records SL step via `recordPriceAdjustment` into `stopAdjustments`. | `stopLoss`, `initialStopLoss`, `stopAdjustments` |
| | Take profit price | `#flow-tp` in `TicketCard` (`bg-profit`, `GlyphTarget`) | `cleanPrice`. Validates side vs. `entryN` (`levelNote`). Foot shows `rewardPts` (`pts from entry`). | `takeProfit` |
| | Level validation note | `levelNote` (`role="status"`) | Warns if SL is on wrong side of entry or TP is on wrong side of entry. | Advisory |
| | Risk/Reward summary | `<StatStrip />` | Auto-calculates `Risk` (pts), `Reward` (pts), `R : R` (`1 : X.X`), and `Realized` (`+/-X.XXR`). | Feeds default `rr` when manual R is blank |
| | Trailing Stop Trail | `<StopTrailInteractive />` (`src/components/journal/stop-trail-card.tsx`) | Tracks initial SL + every SL move (`SL1 → SL2 → …`), move count, direction (`tightened` / `to_breakeven` / `trailed_profit` / `widened`), points delta, elapsed time since previous move, preset reason pills + custom reason note, inline `+ Record SL move` form, edit/delete step, and `summarizeStopTrail` sync into `review.execution.movedStop` & `movedStopReason`. | `stopAdjustments[]`, `initialStopLoss`, `stopLoss`, `review.execution.movedStop`, `review.execution.movedStopReason` |
| **Peak profit & exit link** | `<PeakProfitLinkCard />` (`src/components/journal/stop-trail-card.tsx`) | Shown when `direction !== null` and (`pnlDone` or MFE/MAE/`exitN` present) | Inputs for **MFE** (`maxProfit` $, `maxProfitPrice`), **MAE** (`maxLoss` $, `maxLossPrice`), **Exit reason** chips (`Stop loss`, `Trailed SL`, `Take profit`, `Breakeven`, `Manual`), linked stop step (`exitLinkedStopId`), and **Profit left on table** preset reason (`profitLeftReasonKey`) + freeform note (`profitLeftReason`). Auto-computes profit left on table (`maxProfit - closedPnl`) and syncs early-exit reason into `review.execution.exitedEarly` / `exitedEarlyReason`. | `maxProfit`, `maxProfitPrice`, `maxProfitAt`, `maxLoss`, `maxLossPrice`, `maxLossAt`, `exitReason`, `exitLinkedStopId`, `profitLeftReasonKey`, `profitLeftReason`, `review.execution.exitedEarly`, `review.execution.exitedEarlyReason` |
| **Quantity** | Quantity input + Stepper | `#flow-qty` + `<Stepper />` (press-and-hold repeat `−` / `+`, min `1`) | Required (`> 0`). Default `"1"`. | `quantity` |
| **More detail** (`<Disclosure>`) | Trade Day | `#flow-date` (`TextBox type="date"`, `max={todayKey()}`) | Defaults to `todayKey()`, clamped to `<= todayKey()`. | `date`, `planDate` |
| | R multiple | `#flow-rr` (`TextBox inputMode="decimal"`) | Placeholder shows auto `realizedR` when available (`"auto from your prices"`). Overrides auto `realizedR` if entered. | `rr` |
| **Live Extension / Broker Data** | Partials, Hedges, Fees, IDs | Hydrated from `TradingViewSnapshot` via `resolveSnapshotLevels` | Auto-preserved across sync & save without manual form clutter. | `partialExits`, `linkedHedges`, `realizedPnl`, `unrealizedPnl`, `brokerTradeId`, `brokerSource`, `fees` |

### Import CSV Mode
- File picker (`.csv`, `.txt`, `.tsv`), parsed via `parseTradesCsv`.
- Shows count ready (`N trades ready`), `Change file` button, and preview list of first 4 rows (`date · instrument` and `pnl`) plus `+N more`.
- Primary action label switches to `Import N`.

### Footer, Shortcuts & Persistence
- Primary button: `Save trade` (or `Import N`), shortcut `⌘↵` / `Ctrl↵`.
- Footer hint shows first blocking validation message (`"Enter the net P&L"`, `"Numbers only — negative for a loss"`, `"Choose long or short"`, `"Enter the quantity"`, `"Choose a file to import"`).
- Draft auto-cached locally (`savePlanDraftCache`) every 150ms; cleared on save or close (`×` discards unsaved session).

---

## 2. Review / Autopsy Step (`step === "autopsy"` in `src/components/journal/autopsy.tsx` & `trade-review-flow.tsx`)

### Progressive Questions & Controls (`AutopsyBody` + `useAutopsy`)
| # | Prompt / Section | Controls | Behavior & Gating | Saved Key (`JournalEntry` / `TradeReview`) |
|---|---|---|---|---|
| 0 | **Header & Context** | `StepTitle` (`"Review this trade"`), trade summary pill (P&L, instrument, direction, R, date), optional `Add chart` link if no images | Read-only context for the trade being reviewed. | — |
| 1 | **Did you follow your plan?** | `BinaryChoice` (`Yes` / `No`) | Required (`followedPlan !== null`). | `review.followedPlan`, `followedPlan` |
| 2 | **How did it feel?** | `Chip` list (`PRIMARY_EMOTIONS` + `More…` expanding `MORE_EMOTIONS`) | Required (`emotion !== ""`). | `review.emotion`, `emotion` |
| 3 | **Good process, whatever the P&L?** | `BinaryChoice` (`Yes` / `No`) | Required (`goodProcess !== null`). | `review.goodProcess` |
| 4 | **Mistake of the day** | Mistake category chips (`None` + `MISTAKE_CATEGORIES` including `Other`), optional Minato `auditTrade` suggestion card (accept / dismiss) | Required (`mistake !== ""`). Selecting a preset collapses to an `AnswerList` summary row with `Change`. | `review.mistake`, `mistake` |
| 4a | *If `mistake === "other"`* | `#autopsy-other` text input (`"What was the mistake?"`) + category picker (`Pick a category`, auto-sorted via AI/heuristic) | Required when `Other` is selected. | `review.mistakeOther`, `review.mistakeCategory` |
| 4b | *If `mistake !== "none"`* | **Blunder level** (`Minor` / `Costly` / `Severe` chips) + `#autopsy-note` (`"What happened?"` / `"Why did it happen?"` `TextBlock`) | Blunder level required when a mistake is selected; note optional. | `review.blunderLevel`, `review.mistakeNote` |
| 5 | **One lesson to carry forward** | `#autopsy-lesson` (`TextBlock`) | Optional (or quick-carry). | `review.lesson`, `lesson` |
| 6 | **Tags** | `<TagPanel />` | Add/toggle custom and preset trade tags. | `tags` |
| 7 | **Risk & Stop-Trail Summary** | `<RiskMeter />` + execution summary (`movedStop` / `exitedEarly` from Log Trade) | Displays daily risk usage vs. limit and preserves execution flags. | `review.execution`, `reviewStatus: "reviewed"`, `incomplete: false` |

### Footer, Actions & Shortcuts
- `Complete later` (`QuietButton`): closes/finishes leaving trade marked incomplete for later review.
- `Finish` (`PrimaryButton`, `⌘↵` / `Ctrl↵`): calls `autopsy.submit()`, flushes offline images (`flushOfflineImages`), retries Drive sync, clears draft cache, and transitions to `done` (or collapses embedded Quick Plan).
- Standalone **TradeReviewFlow** (`src/components/journal/trade-review-flow.tsx`): wraps the same `useAutopsy` + `AutopsyBody` inside `Modal` + `SheetFrame` when reviewing an existing trade from Journal or Trade Autopsy.
