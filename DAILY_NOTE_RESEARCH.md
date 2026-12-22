# Edgebook Daily Note — Research & Audit

> Research completed before implementation. Every external claim is linked to its primary or official source; unverified details are explicitly marked `[UNVERIFIED]`.

---

## 1. Product Comparison Table

| Product | Daily Note Surface & Fields | Auto vs. Typed | Pre-Market / Close / Weekly Flow | Rules, Mistakes, Mood & Missed Trades | Trade / Stats / Calendar Links | Hover, Popover & Empty-Day Behaviour | Common User Complaints |
|---|---|---|---|---|---|---|---|
| **TradeZella** | Day tab, Notebook (`Daily Journal`), `Start My Day` (`Prepare` → `Trade` → `Reflect` + permanent `Finish my day` lock). Fields: rich text, custom rule checks, note tags, templates. | **Auto:** net P&L, trades, win rate, mandatory rules. **Typed:** notes, custom rules, note tags. | Explicit 3-step daily routine; weekly/monthly calendar summaries. | Progress Tracker rules (mandatory + custom); note tags do **not** sync with trade tags; missed trades logged as manual trade + `missed` tag or Strategy > Missed Trades tab. | Clicking a calendar day opens that day's trades + daily note side by side. | Supports no-trade and future days; hover tooltips on calendar tiles. `[Exact hover fields UNVERIFIED]` | UI glitches, tag-sync bugs, pricing complaints. |
| **Edgewonk** | `Sessions` (daily/weekly/monthly report cards) + `Notebook`. Fields: session grade, Tiltmeter score, custom mental tags, reflection, missed trades. | **Auto:** session P&L, trade count, Efficiency %. **Typed:** Tiltmeter, mental tags, missed trades, reflection. | Session cards roll up cleanly into Weekly and Monthly reviews. | **Tiltmeter** (discipline/emotion score overlaid on equity curve); custom mental tags; first-class **Missed Trades** with reason tags. | Tiltmeter overlays directly on equity curve; sessions link to constituent trades. | Empty/no-trade days supported in calendar/notebook. `[Exact hover popover UNVERIFIED]` | High manual tagging friction when reviewing many trades. |
| **TraderSync** | `Daily Notes` tab with left day summary card + rich-text editor + trades table directly underneath. | **Auto:** net P&L, intraday running P&L sparkline, up to 6 toggleable metrics. **Typed:** auto-saving rich text (`Saved` label). | Daily focus; weekly/monthly views in separate Reports tab. | Rules/mistakes live mostly on individual trades rather than the day card; auto-save feedback on notes. | Trades table sits directly below the daily note; sparkline reflects intraday sequence. | No-trade days show `—` via `New Note` calendar picker. | Sept 2026 UI redesign criticized as clunky with too many clicks ("once entry fights you, losers are the first trades people stop logging"). |
| **Tradervue** | Journal view grouped by day: date header, day note, day tags, and trade list underneath. | **Auto:** net P&L, volume, trade count, win rate, profit factor, SQN, K-ratio, MFE/MAE in Reports. **Typed:** day notes, tags. | End-of-day review; tag-filtered reports for weekly/monthly check-ins. | Free-form tags for mistakes/mood; no structured pre-market readiness or missed-trade module. | Clicking any day or trade jumps between journal and report stats. | Empty days skipped in default feed unless a manual day note is created. `[Hover popover UNVERIFIED]` | Dated UI; weak psychology/pre-market workflow; advanced metrics gated to Gold tier. |
| **TradesViz** | `Day Explore` + `Day Plan` + `Weekly View` (2026 update) + `Day Calendar`. Fields: day plan checklist, day notes, day tags, realized daily P&L, economic events, trades table. | **Auto:** realized daily P&L, intraday running P&L, closed trades, expectancy, profit factor, max drawdown, macro events. **Typed:** day plan, reflection, next-period focus, day tags. | Pre-market `Day Plan` → `Day Explore` → `Weekly View` carrying forward **`Previous period focus`**. | Rules grouped into Process, Risk guardrails, Outcome targets; day tags separate from trade tags. | Clicking calendar date or chart bar opens `Day Explore` or underlying trades. | Calendar cells color-coded green/red/gray; days without executions stay visible with zero values; hover chart points show values. | Dense, cluttered UI with steep learning curve ("ugly and clunky" on Reddit). |
| **StonkJournal** | Dashboard day notes + P&L heatmap calendar + per-rule compliance sparklines + AI Coach grounded in journal rows. | **Auto:** P&L, win rate, profit factor, max drawdown, rule compliance %, dollar-damage leak ranking. **Typed:** trade/day notes, thesis, setups, rules. | Fast 5-min daily capture ("don't analyze — just capture") + 20-min weekly review + "one specific process change." | Real-time rule compliance + per-rule sparklines; sorts leaks by **dollar damage**; explicitly refuses to fabricate insights when sample size is small (e.g. 5 trades). | Click heatmap day to drill in; every AI/pattern claim links back to exact trade rows. | Heatmap shows P&L per day; low-sample guard shows "not enough to call a pattern." | No direct broker auto-sync on free tier (manual or Pro CSV). |

---

## 2. Verified Sources & Evidence Ledger

### A. Trading Journal Products
- **TradeZella**: [Daily Notes](https://help.tradezella.com/en/articles/5858190-how-to-log-daily-notes-on-the-trades-page) · [Progress Tracker Rules](https://help.tradezella.com/en/articles/10371695-understanding-and-using-progress-tracker-rules) · [Missed Trades](https://help.tradezella.com/en/articles/9737204-how-to-log-missed-trades) · [User Reviews (Trustpilot)](https://www.trustpilot.com/review/tradezella.com)
- **Edgewonk**: [Trading Psychology](https://edgewonk.com/trading-psychology) · [Tiltmeter](https://edgewonk.com/blog/mastering-trading-discipline-with-edgewonks-tiltmeter) · [Features](https://edgewonk.com/features)
- **TraderSync**: [Day Options & Intraday Sparkline](https://tradersync.com/support/how-can-i-choose-what-my-journal-days-show/) · [Add Note & Autosave](https://tradersync.com/support/how-can-i-add-a-note-to-the-journal/) · [No-Trade Day Note](https://tradersync.com/support/how-can-i-add-a-note-for-a-date-on-which-i-had-no-trades/) · [2026 UI Friction Discussion (r/RealDayTrading)](https://www.reddit.com/r/RealDayTrading/comments/1xbtygg/tradersync_issues/)
- **Tradervue**: [Report Stats Documentation](https://www.tradervue.com/help/reports/report_stats) · [Tradervue vs TradesViz User Feedback (r/Daytrading)](https://www.reddit.com/r/Daytrading/comments/1ly231x/any_opinions_on_why_a_service_like_tradervue/)
- **TradesViz**: [Weekly View (2026 Update)](https://www.tradesviz.com/blog/weekly-view/) · [Day Explore Tab](https://www.tradesviz.com/blog/tab-explore-day/) · [Day Calendar Tab](https://www.tradesviz.com/blog/tab-calendar/)
- **StonkJournal**: [Features & Rule Compliance](https://stonkjournal.com/) · [How to Journal Your Trades](https://stonkjournal.com/articles/how-to-journal-your-trades) · [Stock Trading Journal Workflow](https://stonkjournal.com/markets/stock-trading-journal)

### B. Trader Psychology & Behaviour (Original Research)
1. **Emotion Intensity & Performance — Lo, Repin & Steenbarger (2005)**, *American Economic Review*, 95(2), 352–359 · [AEA](https://www.aeaweb.org/articles?id=10.1257/000282805774670095) · [NBER w11243](https://www.nber.org/papers/w11243)
   - **Sample & Finding:** $N = 80$ day-traders over 5 weeks. Higher emotional intensity in response to *both* gains and losses was significantly associated with worse trading performance. No single "ideal trader personality" emerged. Exact regression coefficients `[UNVERIFIED]`.
   - **Study Type / Scope:** **Observational / correlational** (not causal). **Yes — day traders.**
   - **Design Implication:** Track emotional *intensity* (1–5) for both calm/positive and negative states, and display relationships using `"linked with"`, never `"caused by"`.
2. **Emotion Regulation in Traders — Fenton-O'Creevy, Soane, Nicholson & Willman (2011)**, *Journal of Organizational Behavior*, 32(8), 1044–1061 · [Open Research Online](https://oro.open.ac.uk/31984/)
   - **Sample & Finding:** Qualitative interviews across 4 City of London investment banks (secondary literature cites $N = 118$ `[UNVERIFIED from primary full text]`). High performers used *antecedent-focused* regulation (pre-session framing, reappraisal, situation modification) rather than *response-focused* suppression after emotion spikes.
   - **Study Type / Scope:** **Observational / qualitative** (not causal). **No — institutional investment bankers, not retail futures day traders.**
   - **Design Implication:** Put a fast **Before** check-in (readiness + tomorrow's carried-forward rule) *before* the session starts.
3. **Disposition Effect — Odean (1998)**, *Journal of Finance*, 53(5), 1775–1798 · [Author PDF](https://faculty.haas.berkeley.edu/odean/papers%20current%20versions/areinvestorsreluctant.pdf)
   - **Sample & Finding:** 10,000 US discount brokerage accounts (162,948 trades, 1987–1993). Proportion of Gains Realized (PGR) = 14.8% vs. Proportion of Losses Realized (PLR) = 9.8% ($t > 35$); sold winners outperformed held losers by 3.4 pp over the following year.
   - **Study Type / Scope:** **Observational / archival**. **No — retail equity investors, not futures day traders.**
   - **Design Implication:** Include `Early exit` and `Moved SL` as first-class mistake chips linked to actual trade P&L cost.
4. **Overtrading — Barber & Odean (2000); Barber, Lee, Liu & Odean (2009, 2014)**
   - [Barber & Odean 2000 PDF](https://faculty.haas.berkeley.edu/odean/papers%20current%20versions/individual_investor_performance_final.pdf): 66,465 US households (1991–1996); most active quintile earned 11.4% net vs. 17.9% market. **Observational; No — retail equity households.**
   - [Barber et al. 2009](https://academic.oup.com/rfs/article-abstract/22/2/609/1595677): Taiwan Stock Exchange (1995–1999); individuals lost 3.8 pp/yr (27% trading losses, 32% commissions, 34% taxes). **Observational; Mixed.**
   - [Barber et al. 2014](https://faculty.haas.berkeley.edu/odean/papers/day%20traders/The%20Cross-Section%20of%20Speculator%20Skill.pdf): TSE 1992–2006 (~450,000 day traders/yr); top-vs-bottom skill spread >60 bps/day; only ~15% profitable net of costs. **Observational; Yes — equity day traders.**
   - **Design Implication:** Show trade count prominently beside net P&L and include `Overtraded` as a default mistake chip.
5. **Revenge Trading & Intraday Reference-Dependent Risk — Coval & Shumway (2005); Thaler & Johnson (1990); Liu et al. (2010)**
   - [Coval & Shumway 2005](https://afajof.org/issue/volume-60-issue-1/) ([WP PDF](https://scispace.com/pdf/do-behavioral-biases-affect-prices-42pcrh1of7.pdf)): 426 CBOT T-bond futures locals (1998). After **morning losses**, traders increased afternoon trade count (+0.124 SD), avg size (+0.086 SD), and dollar risk (+0.141 SD); price-setting trades after morning losses reverted 27% more. **Observational; Yes — CBOT futures traders.**
   - [Thaler & Johnson 1990](https://ideas.repec.org/a/inm/ormnsc/v36y1990i6p643-660.html): Lab experiments establishing "break-even" and "house money" effects. **Experimental (causal in lab); No — non-trader lab subjects.**
   - [Liu et al. 2010](https://pubsonline.informs.org/doi/10.1287/mnsc.1090.1131): TAIFEX index options market makers took higher afternoon risk after morning *gains*. **Observational; Yes — exchange options market makers.**
   - **Design Implication:** Plot an **intraday P&L curve** so morning-loss → afternoon-tilt spirals are visible in 1 second; include `Revenge` mistake chip and `Done by 11:00` rule.
6. **Implementation Intentions ("If ___, then ___") — Gollwitzer (1999); Gollwitzer & Sheeran (2006)**
   - [Gollwitzer & Sheeran 2006](https://www.researchgate.net/publication/37367696_Implementation_Intentions_and_Goal_Achievement_A_Meta-Analysis_of_Effects_and_Processes) (*Advances in Experimental Social Psychology*, 38, 69–119): $k = 94$ independent tests, $N = 8,461$; pooled effect size $d = 0.65$ (medium-to-large) on goal attainment.
   - **Study Type / Scope:** **Experimental meta-analysis (causal)**. **No — general psychology, not traders.**
   - **Design Implication:** Make **Tomorrow** a single structured `"If ___, then ___"` line that automatically surfaces at the top of the next trading day's **Before** stage.
7. **Deliberate Practice — Ericsson, Krampe & Tesch-Römer (1993); Macnamara, Hambrick & Oswald (2014, 2018)**
   - [Macnamara et al. 2014 / 2018 Corrigendum](https://hhs.purdue.edu/skill-learning-and-performance-lab/wp-content/uploads/sites/43/2024/08/macnamara-et-al-2014-deliberate-practice-and-performance-in-music-games-sports-education-and-professions-a-meta-analysis.pdf) ([PubMed](https://pubmed.ncbi.nlm.nih.gov/24986855/)): $k = 88$, $N = 11,135$. Deliberate practice explained 14% of variance overall (corrected 2018), 24% in games, 23% in music, 20% in sports, **1% in professions ($p = .377$)**, and only **4% in low-predictability environments** ($r = .21$).
   - **Study Type / Scope:** **Correlational meta-analysis**. **No — non-traders.**
   - **Design Implication:** Because markets are low-predictability, daily journaling should isolate *controllable process variables* (rules kept, emotion intensity, mistake cost, bias vs execution) rather than assuming outcome = skill, and must enforce a sample-size floor (`< 10 days` → `"Not enough data"`).

### C. Apple Human Interface Guidelines (Verified)
- **Motion** ([HIG Motion](https://developer.apple.com/design/human-interface-guidelines/motion)): Purposeful, brief, interruptible; never the sole state indicator; Reduce Motion replaces spatial slides with opacity fades and removes spring overshoot. Exact millisecond thresholds `[UNVERIFIED in HIG]`.
- **Popovers** ([HIG Popovers](https://developer.apple.com/design/human-interface-guidelines/popovers)): Transient, anchored without covering trigger, viewport-clamped, never stacked/cascaded, autosaves on outside dismiss.
- **Sheets & Modality** ([HIG Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets), [Modality](https://developer.apple.com/design/human-interface-guidelines/modality)): Single scoped task, clear close affordance, never nested sheets.
- **Feedback** ([HIG Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback), [Alerts](https://developer.apple.com/design/human-interface-guidelines/alerts)): Subtle inline `"Saved"` tick in header with `aria-live="polite"`; never pop alerts or intrusive toasts for routine autosaves.
- **Accessibility & Segmented Controls** ([HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [Segmented Controls](https://developer.apple.com/design/human-interface-guidelines/segmented-controls), [Dark Mode](https://developer.apple.com/design/human-interface-guidelines/dark-mode)): Min 44×44 pt touch / 28×28 pt pointer targets; ≥4.5:1 text contrast; segmented control ≤5 equal-width text segments; never auto-dismiss interactive UI on a timer.

---

## 3. Idea Triage (Build / Later / Reject)

| Idea | Tag | One-Line Reason |
|---|---|---|
| One-sheet daily flow with sliding `Before \| Review \| Insights` segmented control | **Build** | Eliminates scrolling walls and keeps end-of-day review under 60 seconds. |
| Interactive 7-day Week Strip with profit/loss/no-trade/empty dots & anchored popover | **Build** | Gives instant weekly rhythm and day-switching without leaving the sheet. |
| Auto-filled Plan vs Actual (locked initial Plan + timestamped changes + verdict) | **Build** | Edgebook already freezes `dailyBias.initialSnapshot`; prevents hindsight bias. |
| Intraday P&L curve with hover/focus trade preview | **Build** | Surfaces Coval & Shumway morning-loss → afternoon-tilt spirals in one glance. |
| Editable 1-tap Rule chips + Rule-kept vs Rule-broken avg R insight | **Build** | Directly ties ICT execution discipline to realized R-multiple. |
| Before/After Emotion chip + 1–5 intensity + Readiness (sleep, focus, state) | **Build** | Directly tests Lo et al. (2005) intensity-performance link with zero typing. |
| Mistake chips linked to specific trades showing dollar & R cost | **Build** | Ranks leaks by actual dollar damage (StonkJournal pattern) instead of guesses. |
| Missed Setup quick log (time, reason chip, optional chart) | **Build** | Captures hesitation/no-fill leaks (Edgewonk pattern) without bloating trade stats. |
| Single `"If ___, then ___"` Tomorrow line carried to next day's Before stage | **Build** | Highest-evidence behavioral intervention ($d = 0.65$, Gollwitzer & Sheeran 2006). |
| Sample-size guard (`< 10 days` → `"Not enough data"`) + `"linked with"` phrasing | **Build** | Prevents false conclusions in noisy low-predictability markets (Macnamara 2014). |
| Separate Weekly Review tab / PDF export | **Later** | Weekly summary already lives inside Insights; standalone export can wait. |
| Trade-level MFE/MAE & Tiltmeter equity overlay across all-time curve | **Later** | Better suited for the main Analytics page once Daily Note data accumulates. |
| Permanent `"Finish my day"` lock (TradeZella pattern) | **Reject** | Traders often review after-hours or add a missed setup later; friction hurts logging. |
| Long-form rich-text journal essay box | **Reject** | Conflicts with the <60s goal and doesn't feed structured insights; Lessons already handles long-form notes. |
| Unsynced note tags separate from trade tags (TradeZella/TradesViz pattern) | **Reject** | Top user complaint across competing journals; creates duplicate data entry. |

---

## 4. The Five Questions the Daily Note Must Answer

1. **Was I ready before the open?** *(Readiness 1–5, sleep, focus, and yesterday's "If ___, then ___" rule.)*
2. **Did my plan match the market—and did I stick to it?** *(Locked Plan vs Actual verdict + timestamped mid-session changes.)*
3. **What actually happened intraday?** *(Net P&L, trades, win rate, R, and intraday P&L curve showing sequence.)*
4. **How did my state and habits affect execution?** *(Rules kept/broken, before/after emotion intensity, and mistake cost linked to trades.)*
5. **What is the one concrete rule for tomorrow?** *(Single `"If ___, then ___"` implementation intention carried into tomorrow's Before view.)*

---

## 5. Final Field List (Every Field Feeds an Insight)

| Field | Stage | Source | Insight It Feeds |
|---|---|---|---|
| `readiness` (1–5 calm→charged), `sleep` (Good/Ok/Low), `focus` (Sharp/Ok/Scattered) | Before | 1-tap | Readiness & intensity vs daily result |
| `planSnapshot` (Bias, SMT, Liquidity, PD Array) | Before & Review | **Auto-filled** from `dailyPlans[date]` (locked) | Bias accuracy vs execution |
| `planVerdict` (`right` / `partly` / `wrong`) + `planChanges[]` (timestamped) | Review | 1-tap + optional note | Bias accuracy vs execution; plan-drift frequency |
| `stats` (Net P&L, Trades, Win Rate, Total R, Intraday Curve) | Review | **Auto-filled** from `entries` on `date` | All outcome correlations & curve inspection |
| `ruleChecks` (`Record<ruleId, boolean>`) + editable custom rules list | Review | 1-tap chips | Rule-kept vs rule-broken avg R; Weekly best habit |
| `mindBefore` / `mindAfter` (`{ emotion, intensity: 1–5 }`) | Before & Review | 1-tap chip + 1–5 | Emotion intensity vs daily result (Lo et al. 2005) |
| `mistakes[]` (`{ id, label, tradeId? }`) + editable custom mistake list | Review | 1-tap chip + trade picker | Mistake frequency & dollar/R cost; Weekly biggest leak |
| `missedSetups[]` (`{ id, time, reason, imageId? }`) | Review | Time + 1-tap chip + optional chart | Hesitation/missed-opportunity tracking |
| `tomorrowIf` + `tomorrowThen` (`"If ___, then ___"`) | Review → Next Day Before | 1 short line | Carried forward as tomorrow's active cue; Weekly one focus |

### Research vs. Spec Resolution Log
- **No conflict on core fields**: Every field in the spec maps directly to either peer-reviewed findings (Lo 2005, Coval & Shumway 2005, Gollwitzer & Sheeran 2006) or proven journal patterns (Edgewonk missed trades, TradesViz carry-forward focus, StonkJournal dollar-damage leaks & sample-size guard).
- **Refinement from Research (TraderSync/Edgewonk friction complaints)**: Mind "Before" is placed in the **Before** stage and Mind "After" in the **Review** stage (with both editable from Review if the user logs at end-of-day) so a tired trader never hunts across tabs.
- **Refinement from Edgebook Audit**: Edgebook's Plan stage (`dailyPlans[date].dailyBias`) **already freezes `initialSnapshot`** and computes `hasNarrativeChanged(initial, current)`. We read both read-only without editing the Plan stage, and also allow timestamped Daily Note plan-change notes if the user logs an adjustment during Review.

---

## 6. Phase 2 App Audit — Auto-Fill & Integration Map

- **Entry Point**: `src/app/(workspace)/lessons/page.tsx` line 206 (`Daily note` button, currently `<Link href="/lessons/new" className="hidden sm:inline-flex">`). Will become a `<button>` visible on all viewports opening the `DailyNoteSheet` modal/sheet springing from the trigger button.
- **Theme & Motion Tokens (`src/app/globals.css`)**: `--canvas`, `--surface`, `--raised`, `--overlay`, `--line`, `--line-soft`, `--line-strong`, `--ink`, `--muted`, `--faint`, `--profit`, `--loss`, `--gold`, `--gold-strong`, `--on-gold`, `--scrim`, `--shadow-overlay`, `motion/react` v12 (`useReducedMotion()`).
- **Hide-P&L Eye Toggle**: `useUi((s) => s.hideBalances)` + `formatSignedMoney(val, currency, { masked: hideBalances })` from `src/lib/format.ts`.
- **NY Trading Date**: `todayKey()`, `addDays()`, `formatDateMedium()`, `weekdayShort()`, `nyHhmm()` from `src/lib/format.ts` & `src/lib/tz.ts`.
- **Auto-Fill Sources (Zero Re-Typing)**:
  1. **Plan stage (`dailyPlans[date]`)**: Bias (`dailyBias.initialSnapshot.read.dailyBias.label` or `plan.bias`), SMT (`formatLargeSmtChip` / `formatSmallSmtChip`), Liquidity (`formatLiquiditySummary` or `plan.drawOnLiquidity`), PD Array (`formatPdArraysChip`), plus locked timestamp (`initialSnapshot.capturedAt` or `plan.createdAt`) and current vs initial diff (`hasNarrativeChanged`).
  2. **Trades (`entries` filtered by `date`)**: Net P&L, trade count, win rate, total R, intraday P&L curve ordered by `entryTime` / `createdAt`, trade list for Mistake linking (with instrument, time, P&L, R), and pre-populated emotion/mistake hints if present on trades.
  3. **No-trade status (`dayLogs`)**: Automatically distinguishes a logged No-Trade day from an empty day on the Week Strip.
  4. **Persistence & Sync (`src/lib/store.ts` + `src/lib/services/storage.ts`)**: Additive `dailyNotes?: Record<string, DailyNoteRecord>` + `settings.dailyNoteConfig` inside `JournalPayload` → IndexedDB + localStorage mirror + Drive `PUT /api/drive/data` (100% offline-first, zero Supabase storage, `"Saved"` tick only after `persist()` resolves).
  5. **Missed Setup Chart Image**: Reuses `processImageFile()` (`src/lib/images.ts`) + `dataStore.putImage()` / `dataStore.getImage()` (IndexedDB + Drive).
