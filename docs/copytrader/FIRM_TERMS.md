# Official Firm Terms Audit (Phase T — Execution Eligibility Gate)

> **Disclaimer:** This document is a technical summary of publicly available firm terms for software-gating purposes. It is **not legal advice**. Default status for every firm is **NOT ELIGIBLE** (`executionEligible: false`, `readOnly: true`, `dataReadApproved: false`, `approvedByUserAt: null`). `UNCLEAR / SILENT` is treated as **NOT ALLOWED**.

- **Audit date:** `2026-12-10`
- **Method:** Live inspection of official public firm pages in Safari (no third-party review sites, no logins, no order-form interaction).
- **Decisions applied:** Decision 10 (Phases 5 & 6 cancelled for DOM-driven order entry on all three firms); Decision 11 (`dataReadApproved: false` default gate for DOM reading; manual input until user approves in writing).

---

## 1. Summary Matrix (Firm x Topic)

| Topic | My Funded Perps | Vest Markets | Tradeify Perps |
| --- | --- | --- | --- |
| **Copy trading (native own-account)** | `ALLOWED` | `ALLOWED` | `ALLOWED` |
| **Copy trading (third-party)** | `PROHIBITED` (except Approved API Partners) | `UNCLEAR` | `PROHIBITED` |
| **Automation / bots / scripts / EAs / APIs / extensions** | `PROHIBITED` (DOM/scraping & abusive bots); `UNCLEAR` (personal REST API key) | `PROHIBITED` (API unavailable on Funded Accounts); `UNCLEAR` (browser extensions) | `PROHIBITED` (explicit ban on bots, scripts, automated tools, undocumented APIs) |
| **Semi-automated / assisted order entry** | `UNCLEAR` | `UNCLEAR` | `PROHIBITED` |
| **Hedging & multiple own accounts** | Multiple own accounts `ALLOWED`; cross-account hedging `PROHIBITED` | Multiple own accounts & opposite positions `ALLOWED`; self-matching & program abuse `PROHIBITED` | Multiple accounts under 1 login `ALLOWED`; opposing positions `PROHIBITED` (including vs. external accounts) |
| **News trading** | `PROHIBITED` (2 min before/after on funded; profits removable) | `ALLOWED` (subject to Temporary Leverage Limits) | `ALLOWED` (5x News Leverage Limit, 10 min before/after; no breach/profit removal) |
| **Minimum hold time** | `ALLOWED` (no minimum hold stated) | `ALLOWED` (scalping explicitly allowed) | `PROHIBITED` for microscalping (>50% profit must be from trades held >10s) |
| **Termination / payout denial / changes to terms** | Broad unilateral termination, profit removal, unilateral terms changes | Broad ban/clawback rights, unilateral amendments without notice | Immediate termination with or without cause, payout forfeiture, rules changeable |
| **Catch-all / scraping clauses** | `PROHIBITED` (scraping outside documented interfaces; undue risk catch-all) | `PROHIBITED` (Program Abuse catch-all; Third-Party Tools at own risk) | `PROHIBITED` (scraping/reverse engineering; undocumented APIs; confidential criteria) |
| **VERDICT** | **`UNCLEAR-ASK-SUPPORT`** *(official Developer API only; **`READ-ONLY`** for browser extension)* | **`UNCLEAR-ASK-SUPPORT`** *(remains **`READ-ONLY`** unless confirmed in writing)* | **`READ-ONLY`** *(permanently; manual input only)* |

---

## 2. Official Evidence by Firm

### Firm 1: My Funded Perps (`Funding Perpetuals Holdings, Inc., d/b/a MyFundedPerpetuals`)

**Verdict:** `UNCLEAR-ASK-SUPPORT` (for documented Developer API only) / `READ-ONLY` (for browser-extension DOM execution).

#### Firm-Owned Allowed Alternatives
- **Native Copy Trading:** Coordinates orders across active same-owner accounts (one lead, one or more followers; funded accounts cannot follow an evaluation lead; follower accounts lock against manual orders while active).
- **Documented Developer API (Beta):** Official REST API (`https://developers.myfundedperpetuals.com/v1/accounts`), CLI, MCP Server, sandbox/test keys, idempotency, and pre-flight `GET /v1/accounts/{account_id}/trading-policy`.

#### Clause-by-Clause Evidence
1. **Changes to Terms**
   - **URL:** `https://myfundedperpetuals.com/terms`
   - **Section:** `1. Acceptance of Terms`
   - **Page last updated:** `8 December 2026` | **Date read:** `2026-12-10`
   - **Quote:** `"MyFundedPerpetuals reserves the right to modify these Terms at any time."`
   - **Summary:** Continued use after updates constitutes acceptance of the revised terms.
2. **Multiple Accounts & Native Copy Trading**
   - **URL:** `https://myfundedperpetuals.com/terms`
   - **Section:** `4. Account Registration` & `26. Version History`
   - **Page last updated:** `8 December 2026` | **Date read:** `2026-12-10`
   - **Quote:** `"This does not restrict same-owner native copy trading permitted under this Agreement."`
   - **Summary:** One personal login per individual, but multiple Challenge/Funded Accounts are allowed under that login. Copying other traders or sharing devices is banned; 8 Dec 2026 update added Approved API Partners exception in Section 4.
3. **Native Copy Trading Guide**
   - **URL:** `https://docs.myfundedperpetuals.com/guides/copy-trading-guide`
   - **Section:** `Copy Trading Guide — Overview & Rules`
   - **Page last updated:** Not shown | **Date read:** `2026-12-10`
   - **Quote:** `"Native copy trading coordinates orders across active challenge accounts"`
   - **Summary:** Same-owner only; funded accounts cannot follow evaluation leads; competition accounts excluded.
4. **Termination & Payout Denial**
   - **URL:** `https://myfundedperpetuals.com/terms`
   - **Section:** `7. Funded Accounts` & `8. Conduct`
   - **Page last updated:** `8 December 2026` | **Date read:** `2026-12-10`
   - **Quote:** `"MyFundedPerpetuals may, at its sole discretion, suspend or terminate any Funded Account"`
   - **Summary:** Prohibited conduct can trigger restriction, suspension, or termination without refund or compensation.
5. **Automation, Bots, Scripts, External Copiers, Hedging & Scraping Catch-All**
   - **URL:** `https://myfundedperpetuals.com/terms`
   - **Section:** `8. Conduct (Prohibited Conduct)`
   - **Page last updated:** `8 December 2026` | **Date read:** `2026-12-10`
   - **Quotes:**
     - Hedging: `"using multiple accounts to hedge, mirror, or coordinate trades"`
     - API Partner exception: `"except for using your own API key with an Approved API Partner"`
     - Bots/scripts: `"Using automated trading bots, scripts, high-frequency request patterns, mass account control"`
     - Scraping catch-all: `"Reverse engineering, scraping outside documented interfaces, or probing the Service"`
   - **Summary:** Bans cross-account hedging/mirroring, third-party account control/external copy trading (except native same-owner copier and Approved API Partners), bots/scripts that overwhelm the platform, gain latency advantage, or evade controls, and scraping outside documented interfaces.
6. **Documented Developer API (Beta)**
   - **URL:** `https://docs.myfundedperpetuals.com/trading-policy` (and Quickstart)
   - **Section:** `Developers Guide — Quickstart & Account Trading Policy`
   - **Page last updated:** Not shown | **Date read:** `2026-12-10`
   - **Quote:** `"The developer API is in beta and may introduce breaking changes at any time."`
   - **Summary:** Provides official REST endpoints and pre-flight trading policy checks, but does not state whether personal self-built tools using your own API key require Approved API Partner approval.
7. **News Trading & Drawdown / Hold Time**
   - **URL:** `https://docs.myfundedperpetuals.com/guides/challenges-and-rules`
   - **Section:** `Challenges and Rules`
   - **Page last updated:** Not shown | **Date read:** `2026-12-10`
   - **Quotes:** `"Profit from flagged trades can be removed during payout review."` / `"A momentary touch counts in both directions"`
   - **Summary:** Fills within 2 minutes before to 2 minutes after restricted news are flagged on funded accounts; drawdown is checked continuously on equity midpoint; daily loss resets at midnight `America/New_York`; no minimum hold time stated.

---

### Firm 2: Vest Markets (`Vest Labs Inc.`)

**Verdict:** `UNCLEAR-ASK-SUPPORT` (stays `READ-ONLY` unless confirmed in writing).

#### Firm-Owned Allowed Alternatives
- **Built-in Multi-Account Trading:** Official native UI feature allowing one order to be placed across up to 10 of your own Vest accounts at once, with `Copy` or `Proportional` sizing mode (`https://docs.vestmarkets.com/trading/multi-account-trading`).
- **API Trading:** **NOT available** on Evaluation, Live Funded, or Instant Accounts.

#### Clause-by-Clause Evidence
1. **Changes to Terms**
   - **URL:** `https://next.vestmarkets.com/prop-terms-of-service`
   - **Section:** `Preamble`
   - **Page last updated:** `December 8, 2026` | **Date read:** `2026-12-10`
   - **Quote:** `"This Agreement may be amended, changed, or updated by us at any time"`
   - **Summary:** Amendments can be made at any time without prior notice.
2. **Prohibited Uses, Self-Matching, Hedging & Termination / Payout Clawback**
   - **URL:** `https://next.vestmarkets.com/prop-terms-of-service`
   - **Section:** `5. Prohibited Uses` & `6(d) Compensation`
   - **Page last updated:** `December 8, 2026` | **Date read:** `2026-12-10`
   - **Quotes:**
     - Self-matching: `"we will permanently ban you from the Program"`
     - Ordinary hedging carve-out: `"Ordinary hedging and bona fide use of authorized discounts"`
     - Payout denial: `"invalidate affected results, cancel, withhold, reverse or recover any compensation"`
   - **Summary:** Permanently bans self-matching and prohibits exploiting the program's economic structure across multiple accounts (including external platforms), while clarifying that ordinary hedging without program exploitation is not a Prohibited Use. Broad power to withhold, reverse, or recover compensation and terminate accounts.
3. **Third-Party Tools (Extensions, Bots, Scripts, Trade Copiers)**
   - **URL:** `https://next.vestmarkets.com/prop-terms-of-service`
   - **Section:** `9. Third-Party Resources, Promotions and Tools`
   - **Page last updated:** `December 8, 2026` | **Date read:** `2026-12-10`
   - **Quotes:** `"software, bots, scripts, browser extensions, APIs, analytics, trade copiers"` / `"Your use of any Third-Party Tool is entirely at your own risk"`
   - **Summary:** Explicitly names browser extensions, bots, scripts, APIs, and trade copiers as Third-Party Tools, disclaims liability, and states their use does not excuse any violation. Does **not** explicitly grant permission to use browser extensions for automated order submission or DOM scraping on Funded Accounts (`UNCLEAR` = NOT ALLOWED).
4. **API Trading Unavailable on Funded Accounts**
   - **URL:** `https://next.vestmarkets.com/faq` & `https://docs.vestmarkets.com/vest-capital/overview`
   - **Section:** `Funded Accounts -> Risk Rules -> Is API trading supported on Funded Accounts?` & `Requirements & limits`
   - **Page last updated:** Not shown | **Date read:** `2026-12-10`
   - **Quote:** `"API trading is not available in the Evaluation Phase or on Live Funded Accounts"`
   - **Summary:** API trading is explicitly disabled on all Vest Capital accounts (Evaluation, Live Funded, Instant).
5. **Strategies, Opposite Positions, News Trading & Temporary Leverage Limits (TLL)**
   - **URL:** `https://next.vestmarkets.com/faq` (and `https://docs.vestmarkets.com/trading/temporary-leverage-limits-tll`)
   - **Section:** `Funded Accounts -> Risk Rules`
   - **Page last updated:** Not shown | **Date read:** `2026-12-10`
   - **Quotes:**
     - Strategies: `"Scalping, news trading and high-frequency trading are allowed"`
     - Opposite positions: `"Cross-account trading, same or multi asset, is allowed"`
     - News: `"You can trade before, during and after news releases."`
   - **Summary:** No consistency rule and no minimum hold time. Opposite positions across your own accounts are allowed (self-matching banned). News trading is allowed, but TLL caps leverage (5x index perps/FX, 3x gold/silver, 1x single stocks) from 5 min before to 1 min after NFP, CPI, PPI, FOMC, NVIDIA earnings, and single-stock earnings (plus weekends from Fri 4:10 PM ET), auto-cancelling/reducing positions >2% over the limit (or full close if equity is >1% below starting capital).
6. **Native Multi-Account Trading**
   - **URL:** `https://docs.vestmarkets.com/trading/multi-account-trading`
   - **Section:** `Multi-Account Trading`
   - **Page last updated:** Not shown | **Date read:** `2026-12-10`
   - **Quote:** `"place one order across up to 10 of your Vest accounts at once."`
   - **Summary:** Built-in Vest UI feature with `Copy` and `Proportional` sizing modes; applies to one account group (Primary, Evaluation, or Funded) per order.

---

### Firm 3: Tradeify Perps (`Tradeify FX LLC`)

**Verdict:** **`READ-ONLY`** (permanently — explicit contractual prohibition AND Decisions 3, 10, 11; manual input only).

#### Firm-Owned Allowed Alternatives
- **Platform's Own Copy-Trading Feature:** Allowed strictly between your own accounts under Annex A Section A.17.2, provided it does not create Opposing Positions.

#### Clause-by-Clause Evidence
1. **Automated Trading & Copy Trading (Explicit Prohibition)**
   - **URL:** `https://www.tradeifyperps.co/funded-trader-agreement`
   - **Section:** `Annex A — A.17 Automated trading; copy trading`
   - **Page last updated:** `4 December 2026` | **Date read:** `2026-12-10`
   - **Quotes:**
     - A.17.1: `"You must not use bots, scripts or other automated tools to place"`
     - A.17.2: `"Copying trades between your own accounts is allowed, using the Platform's copy-trading feature"`
   - **Summary:** Automated trading is not available on the Platform. Bots, scripts, and any other automated tools to place or manage trades are explicitly prohibited, except the Platform's own built-in copy-trading feature between your own accounts. Copying/mirroring with any other person is prohibited.
2. **Undocumented APIs & Scraping Catch-All**
   - **URL:** `https://www.tradeifyperps.co/funded-trader-agreement` & `https://www.tradeifyperps.co/terms`
   - **Section:** `FTA Section 6.2(d)` & `Terms of Use Section 11.2 (Licence)`
   - **Page last updated:** `4 December 2026` (FTA) / `20 November 2026` (Terms) | **Date read:** `2026-12-10`
   - **Quotes:**
     - FTA 6.2(d): `"using undocumented APIs, endpoints or technical vulnerabilities"`
     - Terms 11.2: `"You may not copy, modify, distribute, frame, reproduce... scrape... reverse engineer"`
   - **Summary:** Explicitly bans undocumented APIs/endpoints and prohibits scraping, modifying, or reverse engineering any part of the Services without written permission.
3. **Hedging & Multiple Accounts**
   - **URL:** `https://www.tradeifyperps.co/funded-trader-agreement`
   - **Section:** `Section 9.6 (One login per household)` & `Annex A — A.13.1, A.14 (Hedging and Opposing Positions)`
   - **Page last updated:** `4 December 2026` | **Date read:** `2026-12-10`
   - **Quote:** `"You must not hold Opposing Positions in (a) the same instrument"`
   - **Summary:** One Tradeify login per household (shared with Tradeify Futures); multiple Evaluation/Funded accounts allowed under that login. Holding opposing long/short positions in the same instrument or same Product Group is strictly prohibited across a single account, multiple Tradeify accounts, **or external accounts**.
4. **News Trading (5x News Leverage Limit) & Minimum Hold (Microscalping)**
   - **URL:** `https://www.tradeifyperps.co/funded-trader-agreement`
   - **Section:** `Annex A — A.11 News Leverage Limit` & `A.16 Microscalping`
   - **Page last updated:** `4 December 2026` | **Date read:** `2026-12-10`
   - **Quotes:**
     - A.11.1: `"During a News Window, maximum leverage on the affected markets is temporarily reduced to 5x."`
     - A.16: `"50% or more of your account profit must come from trades held longer"`
   - **Summary:** News trading is allowed (no breach, no profit removal), but leverage is automatically capped at 5x from 10 minutes before to 10 minutes after red-folder ForexFactory high-impact events (and 30 min before/after exact company earnings). Under A.16, at least 50% of account profit must come from trades held longer than 10 seconds.
5. **Termination, Payout Denial & Changes to Terms**
   - **URL:** `https://www.tradeifyperps.co/funded-trader-agreement` & `https://www.tradeifyperps.co/terms`
   - **Section:** `FTA Section 16 (Term; suspension; termination)` & `Terms Section 2.27`
   - **Page last updated:** `4 December 2026` (FTA) / `20 November 2026` (Terms) | **Date read:** `2026-12-10`
   - **Quotes:**
     - FTA 16.3: `"The Company may terminate immediately on a Breach, with forfeiture of unpaid payouts"`
     - FTA 16.4: `"end your access to the Platform... at any time, with or without cause"`
     - Terms 2.27: `"Trading Rules set out in Annex A... as changed from time to time."`
   - **Summary:** May terminate immediately for breach (with forfeiture of unpaid payouts and Live Fund) or without cause based on confidential criteria; Trading Rules may be changed from time to time.

---

## 3. What I Could Not Verify

1. **My Funded Perps — Post-Pass Funded Trader Customer Agreement:** Section 25 of the Terms of Use states that the Funded Trader Customer Agreement and its appendices supersede the Terms of Use on direct conflict, but that contract is not publicly accessible without passing an evaluation.
2. **My Funded Perps — Approved API Partners & Personal API Key Scope:** The public Terms do not publish the list of Approved API Partners or state whether a self-built personal tool using your own Developer API key is allowed without Approved API Partner status.
3. **Vest Markets — Browser Extension Order Entry / DOM Reading on Funded Accounts:** Section 9 acknowledges browser extensions as Third-Party Tools used at your own risk, while the FAQ disables API trading on Funded Accounts; no public page explicitly confirms whether a personal browser extension reading or submitting UI orders is allowed or considered Program Abuse.
4. **Vest Markets — General Exchange Terms of Service:** Separate from the Prop Trading Terms of Service (`prop-terms-of-service`); not audited in full since this project targets Vest Capital Funded Accounts.
5. **Tradeify Perps — Live Trader Agreement & Help Centre UI Steps:** Recital F of the Funded Trader Agreement references a separate Live Trader Agreement for Live Accounts (not publicly linked on the legal tabs), and individual `help.tradeifyperps.co` UI walkthrough articles were not opened because Annex A of the Funded Trader Agreement already sets the binding Trading Rules.

---

## 4. Draft Support Emails (DO NOT SEND WITHOUT REVIEW)

*(No email drafted for Tradeify Perps — it is explicitly `PROHIBITED` and permanently `READ-ONLY` / manual input only.)*

### Draft 1: My Funded Perps (Updated — Personal Developer API Key Only)
- **To:** `support@myfundedperpetuals.com`
- **Subject:** Written confirmation on personal Developer API key use on my own accounts
- **Body:**

> Hello MyFundedPerps Support,
>
> I trade my own accounts on MyFundedPerps and am not acting as a third-party provider or sharing credentials with anyone. Using my own personal Developer API key through your documented Developer API on my own computer, is it permitted on both Evaluation and Funded Accounts to:
>
> 1. Poll read-only account, balance, drawdown, position, and trading-policy endpoints for my own journaling and position-sizing tool; and
> 2. Submit orders on my own accounts via the documented Developer API after I manually decide on a trade and apply my own position sizing?
>
> Specifically, does personal self-use of my own Developer API key require "Approved API Partner" status under Section 4 / Section 8 of the Terms of Use, or is it permitted for an individual trader on their own accounts? Please confirm in writing.
>
> Thank you.

### Draft 2: Vest Markets
- **To:** `support@vestmarkets.com` (cc/alt from Prop Terms: `team@vest.exchange`)
- **Subject:** Written confirmation on personal TradingView browser extension for own account
- **Body:**

> Hello Vest Markets Support,
>
> I trade my own account. I use a personal browser extension on my own computer that fills and submits orders on your platform after I place a trade myself in TradingView, and applies my own position sizing. Is this permitted under your terms? Please confirm in writing.
>
> Thank you.
