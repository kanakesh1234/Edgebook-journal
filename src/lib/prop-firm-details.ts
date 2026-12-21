/* Auto-generated verified metadata from official prop firm rules & Inklyn reference checks. */

export interface PropFirmDetails {
  id: string;
  name: string;
  monogram: string;
  accent: string;
  website: string;
  markets: ("futures" | "cfd" | "perps")[];
  sources: string[];
  verifiedAt: string;
  notes: string[];
  missingDisclosures: string[];
}

export interface PresetExtraMeta {
  /** Verified max contracts / mini cap (e.g. "5", "4"). */
  mc?: string;
  /** Verified listed evaluation fee in USD. */
  lp?: number;
  /** Listed billing frequency. */
  bm?: "monthly" | "one_time";
  /** Verified funded activation fee (0 when none). */
  af?: number;
  /** Verified evaluation reset fee. */
  rf?: number;
  /** Rules verification date string. */
  vc?: string;
  /** Price verification date string. */
  pc?: string;
}

export const PROP_FIRM_DETAILS: Record<string, PropFirmDetails> = {
  "topstep": {
    "id": "topstep",
    "name": "Topstep",
    "monogram": "T",
    "accent": "#22c55e",
    "website": "topstep.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://help.topstep.com/en/articles/8284197-trading-combine-parameters",
      "https://help.topstep.com/en/articles/8284215-express-funded-account-parameters",
      "https://help.topstep.com/en/articles/15520357-topstep-labs"
    ],
    "verifiedAt": "Oct 24, 2026",
    "notes": [
      "The Labs static Combines have no funded preset: their XFA floor moves to $0 on the first payout, which Ink doesn't model."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "apex": {
    "id": "apex",
    "name": "Apex",
    "monogram": "AP",
    "accent": "#38bdf8",
    "website": "apextraderfunding.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://apextraderfunding.com/help-center/eod-trailing-drawdown-accounts/eod-drawdown-explained/",
      "https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-explained/"
    ],
    "verifiedAt": "2026-10-07",
    "notes": [],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "myfundedfutures": {
    "id": "myfundedfutures",
    "name": "MyFundedFutures",
    "monogram": "MF",
    "accent": "#6366f1",
    "website": "myfundedfutures.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://help.myfundedfutures.com/en/articles/14290805-builder-plan-50k-a-comprehensive-guide",
      "https://help.myfundedfutures.com/en/articles/16158363-rapid-eod-50k-a-comprehensive-look",
      "https://help.myfundedfutures.com/en/articles/14116402-rapid-plan-25k-a-comprehensive-look",
      "https://help.myfundedfutures.com/en/articles/13134709-rapid-plan-50k-a-comprehensive-look",
      "https://help.myfundedfutures.com/en/articles/13286542-rapid-plan-100k-a-comprehensive-look",
      "https://help.myfundedfutures.com/en/articles/13286582-rapid-plan-150k-a-comprehensive-look",
      "https://help.myfundedfutures.com/en/articles/17573707-comprehensive-look-into-redesigned-pro-plan",
      "https://help.myfundedfutures.com/en/articles/18543937-signature-plans-a-comprehensive-guide",
      "https://help.myfundedfutures.com/en/articles/8348565-end-of-day-eod-drawdown-explained"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "Signature plans (formerly Studio #001–#003) use a static Max Loss Limit, trade micros only (5/10/20 micros), and have no daily loss limit, consistency rule, or minimum trading days."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "lucid-trading": {
    "id": "lucid-trading",
    "name": "Lucid Trading",
    "monogram": "LT",
    "accent": "#a855f7",
    "website": "lucidtrading.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://support.lucidtrading.com/en/articles/12890029-lucidpro-evaluation-account",
      "https://support.lucidtrading.com/en/articles/12890069-lucidpro-funded-account",
      "https://support.lucidtrading.com/en/articles/12945790-lucidflex-evaluation-account",
      "https://support.lucidtrading.com/en/articles/12945795-lucidflex-funded-account",
      "https://support.lucidtrading.com/en/articles/16033858-luciddaily-customization",
      "https://support.lucidtrading.com/en/articles/12890148-luciddirect-funded-account",
      "https://support.lucidtrading.com/en/articles/12945805-lucidflex-consistency-percentage",
      "https://support.lucidtrading.com/en/articles/15997244-luciddaily-funded-account",
      "https://support.lucidtrading.com/en/articles/12945815-lucidflex-drawdown"
    ],
    "verifiedAt": "Oct 24, 2026",
    "notes": [
      "$600 · soft · optional · 60% of best close above a +$1,100 close",
      "$1,200 · soft · optional · 60% of best close above a +$2,100 close",
      "$1,800 · soft · optional · 60% of best close above a +$3,100 close",
      "$2,700 · soft · optional · 60% of best close above a +$4,600 close",
      "$1,200 · soft · 60% of best close above a +$2,100 close",
      "$2,100 · soft · 60% of best close above a +$3,600 close",
      "$3,000 · soft · 60% of best close above a +$5,100 close",
      "for LucidFlex and LucidDaily evaluations; the standard plan is 40%. Pick the preset that matches what you bought."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "alpha-futures": {
    "id": "alpha-futures",
    "name": "Alpha Futures",
    "monogram": "AF",
    "accent": "#3b82f6",
    "website": "alpha-futures.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://help.alpha-futures.com/en/articles/11771813-zero-account-overview",
      "https://help.alpha-futures.com/en/articles/11632512-standard-account-overview",
      "https://help.alpha-futures.com/en/articles/11634907-advanced-account-overview",
      "https://help.alpha-futures.com/en/articles/15838742-direct-account-overview"
    ],
    "verifiedAt": "Oct 24, 2026",
    "notes": [
      "40% since last payout · warning · exactly 40% is over",
      "20% since last payout · warning · exactly 20% is over"
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "tradeify": {
    "id": "tradeify",
    "name": "Tradeify",
    "monogram": "TF",
    "accent": "#0ea5e9",
    "website": "tradeify.co",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://help.tradeify.co/en/articles/10495915-growth-evaluation-accounts",
      "https://help.tradeify.co/en/articles/10495897-rules-trailing-max-drawdowns",
      "https://help.tradeify.co/en/articles/12853921-select-evaluation-accounts",
      "https://help.tradeify.co/en/articles/16497699-300k-select-account",
      "https://help.tradeify.co/en/articles/12853966-select-flex-and-select-daily-payout-policies",
      "https://help.tradeify.co/en/articles/10495938-lightning-funded-accounts"
    ],
    "verifiedAt": "Oct 24, 2026",
    "notes": [
      "$1,250 · soft · $2,000 at +$3,000 (resets on payout)",
      "$2,500 · soft · $3,500 at +$6,000 (resets on payout)",
      "$3,750 · soft · $5,000 at +$9,000 (resets on payout)",
      "$2,500 · soft · $4,000 at +$6,000 (resets on payout)",
      "$3,000 · soft · $5,250 at +$9,000 (resets on payout)"
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "take-profit-trader": {
    "id": "take-profit-trader",
    "name": "Take Profit Trader",
    "monogram": "TP",
    "accent": "#10b981",
    "website": "takeprofittrader.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://takeprofittraderhelp.zendesk.com/hc/en-us/articles/15170265979165-Rule-3-Do-Not-Hit-End-Of-Day-EOD-Maximum-Trailing-Drawdown",
      "https://takeprofittraderhelp.zendesk.com/hc/en-us/articles/15171769361053-PRO-Account-Rules"
    ],
    "verifiedAt": "Oct 23, 2026",
    "notes": [],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "fundednext": {
    "id": "fundednext",
    "name": "FundedNext",
    "monogram": "FN",
    "accent": "#8b5cf6",
    "website": "fundednext.com",
    "markets": [
      "futures",
      "cfd"
    ],
    "sources": [
      "https://helpfutures.fundednext.com/en/articles/17229829-fundednext-futures-flex-challenge-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17229848-fundednext-futures-flex-fundednext-account-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17229677-fundednext-futures-rapid-pro-challenge-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17229713-fundednext-futures-rapid-pro-fundednext-account-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17229762-fundednext-futures-rapid-daily-challenge-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17229779-fundednext-futures-rapid-daily-fundednext-account-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17430065-fundednext-futures-direct-account-all-rules",
      "https://helpfutures.fundednext.com/en/articles/17242064-how-can-i-withdraw-my-performance-reward",
      "https://help.fundednext.com/en/articles/17255124-stellar-2-step-challenge",
      "https://help.fundednext.com/en/articles/17252927-stellar-1-step-account",
      "https://help.fundednext.com/en/articles/17253939-stellar-lite-account",
      "https://help.fundednext.com/en/articles/17253243-stellar-instant-account"
    ],
    "verifiedAt": "Nov 1, 2026",
    "notes": [
      "Stellar plans are CFD & Forex: the trading day starts at 5pm ET (00:00 server time), and FundedNext counts open trades, which Ink can't see, so limits are estimates. The daily loss amount is a percent of the initial balance and stays fixed. FundedNext doesn't state the balance or floor after a reward on these plans: Ink keeps the floor and lowers the rule balance by the payout."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "tradeday": {
    "id": "tradeday",
    "name": "TradeDay",
    "monogram": "TD",
    "accent": "#14b8a6",
    "website": "tradeday.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://tradeday.freshdesk.com/en/support/solutions/articles/103000405228",
      "https://tradeday.freshdesk.com/en/support/solutions/articles/103000008847",
      "https://tradeday.freshdesk.com/en/support/solutions/articles/103000404096"
    ],
    "verifiedAt": "Oct 24, 2026",
    "notes": [],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "earn2trade": {
    "id": "earn2trade",
    "name": "Earn2Trade",
    "monogram": "E2",
    "accent": "#f59e0b",
    "website": "earn2trade.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://www.earn2trade.com/trader-career-path",
      "https://www.earn2trade.com/gauntlet-mini"
    ],
    "verifiedAt": "Oct 23, 2026",
    "notes": [
      "Earn2Trade's LiveSim (funded) accounts have no preset yet: whether a withdrawal moves the floor isn't stated."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "bulenox": {
    "id": "bulenox",
    "name": "Bulenox",
    "monogram": "BU",
    "accent": "#60a5fa",
    "website": "bulenox.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://bulenox.com/help-center/qualification",
      "https://bulenox.com/help-center/master"
    ],
    "verifiedAt": "Oct 24, 2026",
    "notes": [
      "Evaluation is Bulenox's Qualification account; Funded is the Master account."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "ftmo": {
    "id": "ftmo",
    "name": "FTMO",
    "monogram": "FT",
    "accent": "#38bdf8",
    "website": "ftmo.com",
    "markets": [
      "cfd",
      "futures"
    ],
    "sources": [
      "https://ftmo.com/en/trading-objectives/#2-step",
      "https://ftmo.com/en/trading-objectives/#1-step",
      "https://ftmo.com/en/futures/comparison-table/"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 6pm ET (00:00 Prague). A reward on a 1-Step FTMO Account restarts the balance and floor. FTMO checks equity including open trades; Ink sees closed trades only. Futures (Growth, Pro): the trading day starts at 6pm ET. Max loss is end of day and locks at the starting balance. Growth has no daily loss in the evaluation and a soft one (paused for the day) on Sim-Funded; Pro daily loss is a fail. The Sim-Funded scaling plan isn't tracked: the cap is the top tier (5, 10 or 15 minis)."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "the5ers": {
    "id": "the5ers",
    "name": "The5ers",
    "monogram": "5%",
    "accent": "#f97316",
    "website": "the5ers.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://the5ers.com/high-stakes/",
      "https://the5ers.com/hyper-growth/",
      "https://the5ers.com/faqs/how-do-you-define-a-profitable-day-in-the-progrowth-program/",
      "https://the5ers.com/bootcamp/"
    ],
    "verifiedAt": "Nov 1, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 5pm ET (00:00 MT5 server time). The daily loss amount shown is day one's; after that it follows the balance at the start of the day. The5ers also counts equity; Ink sees closed trades only. A Bootcamp account grows at each stage: $5K, $10K, $15K, then $20K funded, and likewise up to $100K and $250K. Funded scaling targets aren't tracked."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "blue-guardian": {
    "id": "blue-guardian",
    "name": "Blue Guardian",
    "monogram": "BG",
    "accent": "#2563eb",
    "website": "blueguardian.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://help.blueguardian.com/en/articles/14061082-instant-standard-account-rules",
      "https://help.blueguardian.com/en/articles/14062186-1-step-standard-rules",
      "https://help.blueguardian.com/en/articles/16444654-1-step-nano-rules",
      "https://help.blueguardian.com/en/articles/14062291-2-step-standard-rules",
      "https://help.blueguardian.com/en/articles/16445450-2-step-nano-rules"
    ],
    "verifiedAt": "Nov 1, 2026",
    "notes": [
      "20% since last payout · warning · exactly 20% is over",
      "15% since last payout · warning · exactly 15% is over",
      "50% since last payout · warning · exactly 50% is over",
      "CFD & Forex: the trading day starts at 5pm ET. The daily loss amount is a percent of the initial balance and stays fixed; Blue Guardian measures it from the higher of balance or equity, and Ink sees closed trades only, so limits are estimates. 2-Step Nano shows $25K only for now."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "fxify": {
    "id": "fxify",
    "name": "FXIFY",
    "monogram": "FX",
    "accent": "#ec4899",
    "website": "fxify.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://fxify.com/programs/one-phase/",
      "https://fxify.com/programs/two-phase/",
      "https://fxify.com/programs/three-phase-challenge/",
      "https://fxify.com/programs/instant-funding/",
      "https://fxify.com/programs/lightning-challenge/"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 5pm ET. The daily loss amount is a percent of the initial balance and stays fixed; FXIFY measures it from the balance at 5pm EST the day before, and Ink sees closed trades only, so limits are estimates. Instant Standard and Lightning keep trailing: FXIFY does not say where they stop. Lightning has to pass within 5 trading days; Ink does not track a maximum. Two Phase Classic and Pro are not listed yet."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "brightfunded": {
    "id": "brightfunded",
    "name": "BrightFunded",
    "monogram": "BF",
    "accent": "#eab308",
    "website": "brightfunded.com",
    "markets": [
      "cfd",
      "futures"
    ],
    "sources": [
      "https://help.brightfunded.com/en/articles/14284743-brightfunded-1-step",
      "https://help.brightfunded.com/en/articles/14284817-brightfunded-2-step-bright",
      "https://help.brightfunded.com/en/articles/14284844-brightfunded-2-step-classic",
      "https://brightfunded.com/futures/comparison-table"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 6pm ET (the reset is 23:30 to 23:59 CET). The daily loss amount is a percent of the initial balance and stays fixed; BrightFunded measures it from the higher of balance or equity at the start of the day, and Ink sees closed trades only, so limits are estimates. A payout on a 1-Step funded account starts the max loss again. 2-Step Bright Phase 2 is 5% per the help article; the comparison table shows 4%. Futures (BrightCore, BrightPlus): the trading day starts at 6pm ET; no daily loss limit; BrightCore is end of day, BrightPlus intraday; both keep trailing, as BrightFunded does not say where they stop. BrightCore is capped at 2, 4, 8 or 12 minis."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "fundingpips": {
    "id": "fundingpips",
    "name": "FundingPips",
    "monogram": "FP",
    "accent": "#4f46e5",
    "website": "fundingpips.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://fundingpips.com/",
      "https://help.fundingpips.com/hc/en-us/articles/48368490585105-Compare-Account-Models",
      "https://help.fundingpips.com/hc/en-us/articles/34502027344017-2-Step-Pro",
      "https://fundingpips.com/zero"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 5pm ET (FundingPips resets at 00:00 server time, UTC+2/+3). The daily loss amount is a percent of the initial balance and stays fixed; FundingPips measures it from the higher of balance or equity at the start of the day, and Ink sees closed trades only, so limits are estimates. Student is Phase 1, Practitioner Phase 2, Master Funded. 2-Step shows the 5% daily option and 1-Step Flex the 3% one; the cheaper 3% and 2% options are in the note. Zero trails equity and locks at the start; its 7 profitable days per 30 are not tracked."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "e8-markets": {
    "id": "e8-markets",
    "name": "E8 Markets",
    "monogram": "E8",
    "accent": "#06b6d4",
    "website": "e8markets.com",
    "markets": [
      "cfd",
      "futures"
    ],
    "sources": [
      "https://e8markets.com/"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 5pm ET (E8 resets at 00:00 server time, UTC+2/+3). The daily loss amount is a percent of the initial balance and stays fixed; E8 does not state the basis, and Ink sees closed trades only, so limits are estimates. Each plan shows the site-default drawdown: E8 Pro 8% and E8 One 6% (its daily is 0.66x the drawdown, 3.96%); the other drawdown choices are in the note. E8 One keeps trailing: E8 does not say where it stops. Futures (E8 Signature, E8 Zero Start, E8 Zero Max): the trading day starts at 6pm ET; the max loss is end of day and keeps trailing, as E8 does not say where it stops. E8 Signature funded has a 2% daily limit that pauses the day."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "funded-trading-plus": {
    "id": "funded-trading-plus",
    "name": "Funded Trading Plus",
    "monogram": "FT+",
    "accent": "#10b981",
    "website": "fundedtradingplus.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://fundedtradingplus.com/prop-trading-challenges/compare-challenges"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 5pm ET (the firm words its reset as 23:59 server time, 16:59 EST or 17:00 EST). The daily loss amount is a percent of the initial balance and stays fixed; the basis is not stated, and Ink sees closed trades only, so limits are estimates. Funded daily and max loss are assumed the same as the evaluation. Instant and 1-Step Express keep trailing: the firm does not say where they stop. Pass Now Pay Later comes in 5K, 0K and 00K only."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "alpha-capital-group": {
    "id": "alpha-capital-group",
    "name": "Alpha Capital Group",
    "monogram": "AC",
    "accent": "#64748b",
    "website": "alphacapitalgroup.uk",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://alphacapitalgroup.uk/"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "CFD & Forex: the trading day starts at 5pm ET (Alpha resets at fixed GMT+3 midnight, 4pm ET in US winter). The daily loss is a fixed amount from the plan data; Alpha does not state the basis, and Ink sees closed trades only, so limits are estimates. Funded daily and max loss are assumed the same as the evaluation. Swing lists a best-day rule at some sizes only, which Ink does not track. Alpha One is not listed yet."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "elite-trader-funding": {
    "id": "elite-trader-funding",
    "name": "Elite Trader Funding",
    "monogram": "ET",
    "accent": "#d97706",
    "website": "elitetraderfunding.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://elitetraderfunding.app/1-step-evaluation",
      "https://elitetraderfunding.app/end-of-day-evaluation",
      "https://elitetraderfunding.app/static-drawdown",
      "https://elitetraderfunding.app/diamond-hands-evaluation",
      "https://elitetraderfunding.app/fast-track-evaluation",
      "https://elitetraderfunding.app/direct-to-funded"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "Futures: the trading day starts at 6pm ET. Trailing drawdowns stop at start + $100 once realized profit reaches the drawdown + $100 (the safety net). Funded drawdown and daily loss are assumed the same as the evaluation. Funded min days are the qualified days before the first payout. Diamond Hands shows 5 days to pass (plan page); the comparison table says 10. Only Fast Track has a consistency rule."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "top-one-futures": {
    "id": "top-one-futures",
    "name": "Top One Futures",
    "monogram": "T1",
    "accent": "#0d9488",
    "website": "toponefutures.com",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://help.toponefutures.com/en/articles/15056388-elite-daily-v2-daily-loss-limit-dll-evaluation-phase",
      "https://toponefutures.com/",
      "https://toponefutures.com/elite-access",
      "https://help.toponefutures.com/en/articles/14595155-elite-access-minimum-profitable-trading-days-funded-only",
      "https://help.toponefutures.com/en/articles/10907150-understanding-the-drawdown-lock"
    ],
    "verifiedAt": "Nov 2, 2026",
    "notes": [
      "40% since last payout · warning · exactly 40% is over",
      "20% since last payout · warning · exactly 20% is over",
      "15% since last payout · warning · exactly 15% is over",
      "Futures: the trading day starts at 6pm ET. Max loss is end of day and locks at start + $100 once profit reaches the drawdown + $100; funded accounts also lock there at the first payout. Ignite is not in the lock article, so it keeps trailing. The Elite Daily evaluation daily limit pauses the day; Top One does not say whether funded daily limits pause or fail, so Ink treats them as a fail. Elite Daily $150K shows the help article daily of $1,850 (the homepage says $1,750). Elite Daily minimum days are not stated.",
      "Every firm's rules are also on a public page, one per firm:"
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan — verify against firm docs."
    ]
  },
  "vest-markets": {
    "id": "vest-markets",
    "name": "Vest Markets",
    "monogram": "VM",
    "accent": "#22d3ee",
    "website": "vestmarkets.com",
    "markets": [
      "perps"
    ],
    "sources": [
      "https://vestmarkets.com",
      "https://docs.vestmarkets.com",
      "https://phidiaspropfirm.com/education/vest-markets-rules"
    ],
    "verifiedAt": "Nov 30, 2026",
    "notes": [
      "Simulated perpetual futures across crypto, stocks, indices, commodities, and FX. Personal Limits reset at 6:00 PM ET.",
      "Post-Nov 23, 2026 rewrite: 2-Step is paused; 1-Step defaults to 10% profit target, 6% static equity-based max drawdown (includes open PnL and simulated trading fees), 80% split, no hard daily loss limit, no consistency rule, no minimum trading days, and $0 activation fee.",
      "Instant accounts have no profit target, static max drawdown equal to the one-time fee (2% on $500, 4% on $1K–$100K), 95% profit split, and no reset fee (breached accounts close permanently)."
    ],
    "missingDisclosures": [
      "Max contract / leverage caps vary by asset (up to 50x–75x, reduced to 5x/3x around NFP/CPI/PPI/FOMC/NVDA and Fri 4:10 PM ET); no fixed single contract cap.",
      "No reset fee offered; breached accounts close permanently."
    ]
  },
  "myfundedperps": {
    "id": "myfundedperps",
    "name": "MyFundedPerps",
    "monogram": "MP",
    "accent": "#818cf8",
    "website": "myfundedperpetuals.com",
    "markets": [
      "perps"
    ],
    "sources": [
      "https://myfundedperpetuals.com/",
      "https://docs.myfundedperpetuals.com/guides/challenges-and-rules",
      "https://docs.myfundedperpetuals.com/guides/elite-accounts.md",
      "https://fundedfast.com/firms/myfundedperps"
    ],
    "verifiedAt": "Dec 1, 2026",
    "notes": [
      "Daily loss limit (3% hard) resets at 00:00 America/New_York (calendar day). Select (9% target, 3% static max drawdown) and Elite (10% target, 5% static max drawdown) are 1-phase challenges with no consistency rule and no minimum trading days.",
      "Base profit split is 80% with a 90% upgrade option; one-time evaluation fee."
    ],
    "missingDisclosures": [
      "Leverage/contract limits, funded activation fee, reset fee, fee refund on funding, scaling plan, and Select first-payout timing are not disclosed in public docs."
    ]
  },
  "tradeify-perps": {
    "id": "tradeify-perps",
    "name": "Tradeify Perps",
    "monogram": "TP",
    "accent": "#38bdf8",
    "website": "tradeifyperps.co",
    "markets": [
      "perps"
    ],
    "sources": [
      "https://www.tradeifyperps.co/",
      "https://help.tradeifyperps.co/en/articles/18320071-trading-rules",
      "https://help.tradeifyperps.co/en/articles/18319974-account-sizes-and-pricing",
      "https://phidiaspropfirm.com/education/tradeify-crypto",
      "https://fundedfast.com/firms/tradeify-perps"
    ],
    "verifiedAt": "Dec 4, 2026",
    "notes": [
      "Limitless 1-Step perpetual futures evaluation and funded accounts ($5K–$50K): 10% profit target, 5% static max drawdown, optional 3% soft daily loss limit, no minimum trading days, $0 activation fee, and 80% split + 10% to Live Fund.",
      "Daily session reset is 16:45 ET (modeled with the 17:00 ET cfd session clock, the closest available clock). Optional 50% consistency add-on lowers the one-time evaluation fee."
    ],
    "missingDisclosures": [
      "Reset fees, max funded allocation per trader, leverage/position caps per coin, and final post-beta pricing are not disclosed (beta capped at 1,000 spots).",
      "7-calendar-day inactivity breach rule is not tracked by the rule engine."
    ]
  },
  "city-traders-imperium": {
    "id": "city-traders-imperium",
    "name": "City Traders Imperium",
    "monogram": "CTI",
    "accent": "#0ea5e9",
    "website": "citytradersimperium.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://citytradersimperium.com/1-step-challenge/",
      "https://citytradersimperium.com/2-step-challenge/",
      "https://citytradersimperium.com/direct-funding/",
      "https://citytradersimperium.com/helpcenter/"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "CFD & Forex: 1-Step uses a 5% balance-based trailing drawdown (locks at starting balance) with no daily loss limit; 2-Step uses a 10% static drawdown and 5% daily loss limit; Direct Funding starts funded immediately with 6% static drawdown and no daily loss limit.",
      "Minimum 3 profitable trading days (>=0.5% profit/day) per evaluation phase; no consistency rule for payouts (20% applies only for account scaling)."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and VIP scaling milestones (up to 100% split) vary by plan \u2014 verify against firm docs."
    ]
  },
  "hola-prime": {
    "id": "hola-prime",
    "name": "Hola Prime",
    "monogram": "HP",
    "accent": "#2563eb",
    "website": "holaprime.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://holaprime.com/forex/1-step-prime-challenge/",
      "https://holaprime.com/forex/2-step-prime-challenge/",
      "https://holaprime.com/rulebook/growth-programmes/"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "CFD & Forex: daily loss resets at 17:00 EST based on previous end-of-day balance. 1-Step Prime uses 6% static max drawdown and 3% daily loss; 2-Step Prime uses 10% static max drawdown (8% on $200K) and 5% daily loss (4% on $200K).",
      "1-hour audited payouts on a 14-day bi-weekly cycle with 80% base split (scales up to 95%) and no consistency rule."
    ],
    "missingDisclosures": [
      "News trading, weekend holding, and scaling tiers vary by plan \u2014 verify against firm docs."
    ]
  },
  "breakout": {
    "id": "breakout",
    "name": "Breakout",
    "monogram": "BK",
    "accent": "#10b981",
    "website": "breakoutprop.com",
    "markets": [
      "perps"
    ],
    "sources": [
      "https://www.breakoutprop.com/program-rules/",
      "https://www.breakoutprop.com/pricing/",
      "https://intercom.help/breakoutprop/en/collections/13584460-account-rules"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "Crypto perpetual futures prop firm backed by Kraken/Payward. 1-Step Classic (10% target / 6% static DD), Pro (12% / 5% static DD), and Turbo (9% / 3% static DD) all have 3% hard daily loss (00:30 UTC reset), 0 minimum trading days, and no consistency rule.",
      "Funded accounts offer 80% split (90% with add-on), $50 min net payout, and 24/7 on-demand USDC withdrawals with no payout cap."
    ],
    "missingDisclosures": [
      "Leverage caps vary by crypto pair (up to 5x on BTC/ETH, 2x on altcoins) \u2014 verify against firm docs."
    ]
  },
  "blusky-trading": {
    "id": "blusky-trading",
    "name": "BluSky Trading",
    "monogram": "BS",
    "accent": "#0284c7",
    "website": "blusky.pro",
    "markets": [
      "futures"
    ],
    "sources": [
      "https://help.blusky.pro/en/articles/16300862-propel-plans-phases-rules-and-costs",
      "https://help.blusky.pro/en/articles/16300846-launch-plans-phases-rules-and-costs"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "Futures: Propel ($0 activation fee) and Launch ($99-$179 activation fee) use EOD trailing drawdown on $25K-$100K and static drawdown on $150K-$300K, with 55% evaluation consistency and no daily loss limit during evaluation.",
      "Sim Funded accounts pay 90/10 split with daily Mon-Fri withdrawals ($250 min, 7-day rolling caps of $1,500-$3,000 by size)."
    ],
    "missingDisclosures": [
      "Monthly subscription pricing and live-brokerage graduation terms vary by promotion \u2014 verify against firm docs."
    ]
  },
  "rebelsfunding": {
    "id": "rebelsfunding",
    "name": "RebelsFunding",
    "monogram": "RF",
    "accent": "#3b82f6",
    "website": "rebelsfunding.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://www.rebelsfunding.com/all-the-rules/",
      "https://www.rebelsfunding.com/faq/"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "CFD & Forex: RF Gold (1-phase, 10% target / 6% static DD / 4% funded daily loss), RF Silver (2-phase, 8%+5% / 10% static DD / 5% daily), RF Bronze (3-phase, 5%+5%+5% / 10% static DD / 5% daily), and RF Diamond (10% target / 6% static DD).",
      "75%-80% starting profit split scaling up to 90%, $50 minimum payout, 14-day payout cycle, and no consistency rule."
    ],
    "missingDisclosures": [
      "Challenge list fees vary by promotional tier and currency \u2014 verify current fee at checkout."
    ]
  },
  "lark-funding": {
    "id": "lark-funding",
    "name": "Lark Funding",
    "monogram": "LF",
    "accent": "#14b8a6",
    "website": "larkfunding.com",
    "markets": [
      "cfd"
    ],
    "sources": [
      "https://larkfunding.com/how-it-works",
      "https://helpdesk.larkfunding.com/en/articles/8117403-how-do-payouts-work"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "CFD & Forex: 1-Step (10% target / 7% static DD / 5% daily), 1-Step Max (12% target / 12% static DD / 5% daily), 3-Step (5%+4%+3% / 5% static DD / no daily loss), and Instant (8% trailing DD / 5% daily, 90% split).",
      "Zero minimum trading days and no consistency rule across standard plans; 14-day payout cycle ($100 min) on evals and on-demand 1st payout on Instant."
    ],
    "missingDisclosures": [
      "Some account sizes' exact one-time checkout prices fluctuate with add-ons \u2014 verify at checkout."
    ]
  },
  "hyrotrader": {
    "id": "hyrotrader",
    "name": "HyroTrader",
    "monogram": "HT",
    "accent": "#6366f1",
    "website": "hyrotrader.com",
    "markets": [
      "perps"
    ],
    "sources": [
      "https://www.hyrotrader.com/trading-rules/",
      "https://www.hyrotrader.com/blog/how-much-does-a-funded-account-cost/",
      "https://www.hyrotrader.com/faq/hyrotrader-account/how-much-is-the-profit-split/"
    ],
    "verifiedAt": "Dec 21, 2026",
    "notes": [
      "Crypto perpetual futures prop firm: Hyro Core (10% target / 5% static DD / 3% daily / 4 min days), One-Step (10% / 8% static DD / 4% daily / 3 min days), Two-Step (10%+5% / 10% static DD / 5% daily / 4 min days), and Hyro Instant (5% static DD / 3% daily).",
      "40% consistency rule (of profit target) applies during evaluations only; no consistency rule on funded accounts. 80% split (up to 90% on Standard/Instant), $25 min payout, max 5% of starting balance per payout request."
    ],
    "missingDisclosures": [
      "Per-trade stop-loss requirement (<=3% risk per trade) and max exposure rules are enforced on exchange \u2014 verify against firm docs."
    ]
  }
};

export const PRESET_EXTRAS: Record<string, PresetExtraMeta> = {
  "topstep-combine-evaluation-50k": {
    "mc": "5",
    "lp": 95,
    "bm": "monthly",
    "af": 0,
    "rf": 95,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "topstep-combine-evaluation-100k": {
    "mc": "10",
    "lp": 149,
    "bm": "monthly",
    "af": 0,
    "rf": 149,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "topstep-combine-evaluation-150k": {
    "mc": "15",
    "lp": 229,
    "bm": "monthly",
    "af": 0,
    "rf": 229,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "topstep-labs-static-combine-evaluation-25k": {
    "mc": "2",
    "lp": 75,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "topstep-labs-static-combine-evaluation-50k": {
    "mc": "5",
    "lp": 149,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-builder-evaluation-50k": {
    "mc": "4",
    "lp": 153,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-builder-funded-50k": {
    "mc": "4"
  },
  "myfundedfutures-rapid-eod-evaluation-50k": {
    "mc": "5",
    "lp": 275,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-rapid-eod-funded-50k": {
    "mc": "5"
  },
  "myfundedfutures-rapid-evaluation-25k": {
    "mc": "3",
    "lp": 145,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-rapid-evaluation-50k": {
    "mc": "5",
    "lp": 209,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-rapid-evaluation-100k": {
    "mc": "8",
    "lp": 356,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-rapid-evaluation-150k": {
    "mc": "10",
    "lp": 463,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-rapid-funded-25k": {
    "mc": "3"
  },
  "myfundedfutures-rapid-funded-50k": {
    "mc": "5"
  },
  "myfundedfutures-rapid-funded-100k": {
    "mc": "8"
  },
  "myfundedfutures-rapid-funded-150k": {
    "mc": "10"
  },
  "myfundedfutures-pro-evaluation-50k": {
    "mc": "3",
    "lp": 265,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-pro-evaluation-100k": {
    "mc": "6",
    "lp": 401,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-pro-evaluation-150k": {
    "mc": "9",
    "lp": 557,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "myfundedfutures-pro-funded-50k": {
    "mc": "3"
  },
  "myfundedfutures-pro-funded-100k": {
    "mc": "6"
  },
  "myfundedfutures-pro-funded-150k": {
    "mc": "9"
  },
  "myfundedfutures-pro-one-day-evaluation-50k": {
    "mc": "3"
  },
  "myfundedfutures-studio-001-evaluation-10k": {
    "mc": "10 micros only",
    "lp": 140,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "myfundedfutures-studio-001-funded-10k": {
    "mc": "10 micros only"
  },
  "myfundedfutures-studio-002-evaluation-20k": {
    "mc": "20 micros only",
    "lp": 280,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "myfundedfutures-studio-002-funded-20k": {
    "mc": "20 micros only"
  },
  "myfundedfutures-studio-003-evaluation-5k": {
    "mc": "5 micros only",
    "lp": 75,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "myfundedfutures-studio-003-funded-5k": {
    "mc": "5 micros only"
  },
  "lucid-trading-lucidpro-evaluation-25k": {
    "mc": "2",
    "lp": 108,
    "bm": "monthly",
    "af": 0,
    "rf": 75,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidpro-evaluation-50k": {
    "mc": "4",
    "lp": 172,
    "bm": "monthly",
    "af": 0,
    "rf": 120,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidpro-evaluation-100k": {
    "mc": "6",
    "lp": 272,
    "bm": "monthly",
    "af": 0,
    "rf": 190,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidpro-evaluation-150k": {
    "mc": "10",
    "lp": 365,
    "bm": "monthly",
    "af": 0,
    "rf": 255,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidpro-funded-25k": {
    "mc": "2"
  },
  "lucid-trading-lucidpro-funded-50k": {
    "mc": "4"
  },
  "lucid-trading-lucidpro-funded-100k": {
    "mc": "6"
  },
  "lucid-trading-lucidpro-funded-150k": {
    "mc": "10"
  },
  "lucid-trading-lucidflex-evaluation-25k": {
    "mc": "2",
    "lp": 65,
    "bm": "monthly",
    "af": 0,
    "rf": 45,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-evaluation-50k": {
    "mc": "4",
    "lp": 115,
    "bm": "monthly",
    "af": 0,
    "rf": 80,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-evaluation-100k": {
    "mc": "6",
    "lp": 215,
    "bm": "monthly",
    "af": 0,
    "rf": 150,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-evaluation-150k": {
    "mc": "10",
    "lp": 323,
    "bm": "monthly",
    "af": 0,
    "rf": 225,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-funded-25k": {
    "mc": "2"
  },
  "lucid-trading-lucidflex-funded-50k": {
    "mc": "4"
  },
  "lucid-trading-lucidflex-funded-100k": {
    "mc": "6"
  },
  "lucid-trading-lucidflex-funded-150k": {
    "mc": "10"
  },
  "lucid-trading-luciddaily-eod-evaluation-25k": {
    "mc": "2",
    "lp": 86,
    "bm": "monthly",
    "af": 0,
    "rf": 60,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-evaluation-50k": {
    "mc": "4",
    "lp": 122,
    "bm": "monthly",
    "af": 0,
    "rf": 85,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-evaluation-100k": {
    "mc": "6",
    "lp": 200,
    "bm": "monthly",
    "af": 0,
    "rf": 140,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-evaluation-150k": {
    "mc": "10",
    "lp": 286,
    "bm": "monthly",
    "af": 0,
    "rf": 200,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-evaluation-25k": {
    "mc": "2",
    "lp": 72,
    "bm": "monthly",
    "af": 0,
    "rf": 50,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-evaluation-50k": {
    "mc": "4",
    "lp": 94,
    "bm": "monthly",
    "af": 0,
    "rf": 65,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-evaluation-100k": {
    "mc": "6",
    "lp": 158,
    "bm": "monthly",
    "af": 0,
    "rf": 110,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-evaluation-150k": {
    "mc": "10",
    "lp": 229,
    "bm": "monthly",
    "af": 0,
    "rf": 160,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddirect-funded-25k": {
    "mc": "2"
  },
  "lucid-trading-luciddirect-funded-50k": {
    "mc": "4"
  },
  "lucid-trading-luciddirect-funded-100k": {
    "mc": "6"
  },
  "lucid-trading-luciddirect-funded-150k": {
    "mc": "10"
  },
  "lucid-trading-lucidflex-50-consistency-add-on-evaluation-25k": {
    "mc": "2",
    "lp": 72,
    "bm": "monthly",
    "af": 0,
    "rf": 50,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-50-consistency-add-on-evaluation-50k": {
    "mc": "4",
    "lp": 129,
    "bm": "monthly",
    "af": 0,
    "rf": 90,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-50-consistency-add-on-evaluation-100k": {
    "mc": "6",
    "lp": 243,
    "bm": "monthly",
    "af": 0,
    "rf": 170,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-lucidflex-50-consistency-add-on-evaluation-150k": {
    "mc": "10",
    "lp": 358,
    "bm": "monthly",
    "af": 0,
    "rf": 250,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-50-consistency-add-on-evaluation-25k": {
    "mc": "2",
    "lp": 93,
    "bm": "monthly",
    "af": 0,
    "rf": 65,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-50-consistency-add-on-evaluation-50k": {
    "mc": "4",
    "lp": 136,
    "bm": "monthly",
    "af": 0,
    "rf": 95,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-50-consistency-add-on-evaluation-100k": {
    "mc": "6",
    "lp": 222,
    "bm": "monthly",
    "af": 0,
    "rf": 155,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-eod-50-consistency-add-on-evaluation-150k": {
    "mc": "10",
    "lp": 315,
    "bm": "monthly",
    "af": 0,
    "rf": 220,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-50-consistency-add-on-evaluation-25k": {
    "mc": "2",
    "lp": 79,
    "bm": "monthly",
    "af": 0,
    "rf": 55,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-50-consistency-add-on-evaluation-50k": {
    "mc": "4",
    "lp": 108,
    "bm": "monthly",
    "af": 0,
    "rf": 75,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-50-consistency-add-on-evaluation-100k": {
    "mc": "6",
    "lp": 179,
    "bm": "monthly",
    "af": 0,
    "rf": 125,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-intraday-50-consistency-add-on-evaluation-150k": {
    "mc": "10",
    "lp": 258,
    "bm": "monthly",
    "af": 0,
    "rf": 180,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "lucid-trading-luciddaily-funded-25k": {
    "mc": "2"
  },
  "lucid-trading-luciddaily-funded-50k": {
    "mc": "4"
  },
  "lucid-trading-luciddaily-funded-100k": {
    "mc": "6"
  },
  "lucid-trading-luciddaily-funded-150k": {
    "mc": "10"
  },
  "alpha-futures-zero-evaluation-25k": {
    "mc": "1",
    "lp": 89,
    "bm": "monthly",
    "af": 0,
    "rf": 79,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-zero-evaluation-50k": {
    "mc": "3",
    "lp": 169,
    "bm": "monthly",
    "af": 0,
    "rf": 149,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-zero-evaluation-100k": {
    "mc": "6",
    "lp": 279,
    "bm": "monthly",
    "af": 0,
    "rf": 249,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-zero-funded-25k": {
    "mc": "1"
  },
  "alpha-futures-zero-funded-50k": {
    "mc": "3"
  },
  "alpha-futures-zero-funded-100k": {
    "mc": "6"
  },
  "alpha-futures-standard-evaluation-50k": {
    "mc": "5",
    "lp": 129,
    "bm": "monthly",
    "af": 0,
    "rf": 109,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-standard-evaluation-100k": {
    "mc": "10",
    "lp": 239,
    "bm": "monthly",
    "af": 0,
    "rf": 199,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-standard-evaluation-150k": {
    "mc": "15",
    "lp": 349,
    "bm": "monthly",
    "af": 0,
    "rf": 289,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-standard-funded-50k": {
    "mc": "5"
  },
  "alpha-futures-standard-funded-100k": {
    "mc": "10"
  },
  "alpha-futures-standard-funded-150k": {
    "mc": "15"
  },
  "alpha-futures-advanced-evaluation-50k": {
    "mc": "5",
    "lp": 209,
    "bm": "monthly",
    "af": 0,
    "rf": 189,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-advanced-evaluation-100k": {
    "mc": "10",
    "lp": 349,
    "bm": "monthly",
    "af": 0,
    "rf": 319,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-advanced-evaluation-150k": {
    "mc": "15",
    "lp": 489,
    "bm": "monthly",
    "af": 0,
    "rf": 449,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-futures-advanced-funded-50k": {
    "mc": "5"
  },
  "alpha-futures-advanced-funded-100k": {
    "mc": "10"
  },
  "alpha-futures-advanced-funded-150k": {
    "mc": "15"
  },
  "alpha-futures-direct-funded-25k": {
    "mc": "2"
  },
  "alpha-futures-direct-funded-50k": {
    "mc": "4"
  },
  "alpha-futures-direct-funded-100k": {
    "mc": "8"
  },
  "alpha-futures-direct-funded-150k": {
    "mc": "10"
  },
  "tradeify-growth-evaluation-25k": {
    "mc": "1",
    "lp": 99,
    "bm": "monthly",
    "af": 0,
    "rf": 70,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-growth-evaluation-50k": {
    "mc": "4",
    "lp": 145,
    "bm": "monthly",
    "af": 0,
    "rf": 95,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-growth-evaluation-100k": {
    "mc": "8",
    "lp": 255,
    "bm": "monthly",
    "af": 0,
    "rf": 169,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-growth-evaluation-150k": {
    "mc": "12",
    "lp": 369,
    "bm": "monthly",
    "af": 0,
    "rf": 229,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-growth-funded-25k": {
    "mc": "1"
  },
  "tradeify-growth-funded-50k": {
    "mc": "4"
  },
  "tradeify-growth-funded-100k": {
    "mc": "8"
  },
  "tradeify-growth-funded-150k": {
    "mc": "12"
  },
  "tradeify-select-evaluation-25k": {
    "mc": "1",
    "lp": 109,
    "bm": "monthly",
    "af": 0,
    "rf": 75,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-select-evaluation-50k": {
    "mc": "4",
    "lp": 165,
    "bm": "monthly",
    "af": 0,
    "rf": 109,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-select-evaluation-100k": {
    "mc": "8",
    "lp": 265,
    "bm": "monthly",
    "af": 0,
    "rf": 169,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-select-evaluation-150k": {
    "mc": "12",
    "lp": 369,
    "bm": "monthly",
    "af": 0,
    "rf": 239,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-select-evaluation-300k": {
    "mc": "16",
    "lp": 525,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeify-select-flex-funded-25k": {
    "mc": "1"
  },
  "tradeify-select-flex-funded-50k": {
    "mc": "4"
  },
  "tradeify-select-flex-funded-100k": {
    "mc": "8"
  },
  "tradeify-select-flex-funded-150k": {
    "mc": "12"
  },
  "tradeify-select-flex-funded-300k": {
    "mc": "16"
  },
  "tradeify-select-daily-funded-25k": {
    "mc": "1"
  },
  "tradeify-select-daily-funded-50k": {
    "mc": "4"
  },
  "tradeify-select-daily-funded-100k": {
    "mc": "8"
  },
  "tradeify-select-daily-funded-150k": {
    "mc": "12"
  },
  "tradeify-select-daily-funded-300k": {
    "mc": "16"
  },
  "tradeify-lightning-funded-25k": {
    "mc": "1"
  },
  "tradeify-lightning-funded-50k": {
    "mc": "4"
  },
  "tradeify-lightning-funded-100k": {
    "mc": "8"
  },
  "tradeify-lightning-funded-150k": {
    "mc": "12"
  },
  "take-profit-trader-test-evaluation-25k": {
    "mc": "3",
    "lp": 150,
    "bm": "monthly",
    "af": 130,
    "rf": 79,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "take-profit-trader-test-evaluation-50k": {
    "mc": "6",
    "lp": 170,
    "bm": "monthly",
    "af": 130,
    "rf": 99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "take-profit-trader-test-evaluation-75k": {
    "mc": "9",
    "lp": 245,
    "bm": "monthly",
    "af": 130,
    "rf": 139,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "take-profit-trader-test-evaluation-100k": {
    "mc": "12",
    "lp": 330,
    "bm": "monthly",
    "af": 130,
    "rf": 169,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "take-profit-trader-test-evaluation-150k": {
    "mc": "15",
    "lp": 360,
    "bm": "monthly",
    "af": 130,
    "rf": 199,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-flex-evaluation-50k": {
    "mc": "3",
    "lp": 141.99,
    "bm": "monthly",
    "rf": 82.99,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-flex-evaluation-100k": {
    "mc": "5",
    "lp": 273.99,
    "bm": "monthly",
    "rf": 157.99,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-flex-evaluation-150k": {
    "mc": "8",
    "lp": 490.99,
    "bm": "monthly",
    "rf": 284.99,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-flex-funded-50k": {
    "mc": "3"
  },
  "fundednext-flex-funded-100k": {
    "mc": "5"
  },
  "fundednext-flex-funded-150k": {
    "mc": "8"
  },
  "fundednext-rapid-pro-evaluation-25k": {
    "mc": "2",
    "lp": 125.99,
    "bm": "monthly",
    "rf": 72.99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-rapid-pro-evaluation-50k": {
    "mc": "4",
    "lp": 299.99,
    "bm": "monthly",
    "rf": 172.99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-rapid-pro-evaluation-100k": {
    "mc": "6",
    "lp": 483.99,
    "bm": "monthly",
    "rf": 287.99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-rapid-pro-funded-25k": {
    "mc": "2"
  },
  "fundednext-rapid-pro-funded-50k": {
    "mc": "4"
  },
  "fundednext-rapid-pro-funded-100k": {
    "mc": "6"
  },
  "fundednext-rapid-daily-evaluation-25k": {
    "mc": "2",
    "lp": 125.99,
    "bm": "monthly",
    "rf": 72.99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-rapid-daily-evaluation-50k": {
    "mc": "4",
    "lp": 299.99,
    "bm": "monthly",
    "rf": 177.99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-rapid-daily-evaluation-100k": {
    "mc": "6",
    "lp": 483.99,
    "bm": "monthly",
    "rf": 287.99,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-rapid-daily-funded-25k": {
    "mc": "2"
  },
  "fundednext-rapid-daily-funded-50k": {
    "mc": "4"
  },
  "fundednext-rapid-daily-funded-100k": {
    "mc": "6"
  },
  "fundednext-direct-funded-50k": {
    "mc": "3"
  },
  "fundednext-stellar-2-step-phase-1-evaluation-6k": {
    "lp": 59.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-1-step-evaluation-6k": {
    "lp": 65.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-2-step-phase-1-evaluation-15k": {
    "lp": 119.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-1-step-evaluation-15k": {
    "lp": 129.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-2-step-phase-1-evaluation-25k": {
    "lp": 199.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-1-step-evaluation-25k": {
    "lp": 219.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-2-step-phase-1-evaluation-50k": {
    "lp": 299.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-1-step-evaluation-50k": {
    "lp": 329.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-2-step-phase-1-evaluation-100k": {
    "lp": 549.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-1-step-evaluation-100k": {
    "lp": 569.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-2-step-phase-1-evaluation-200k": {
    "lp": 1099.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-1-step-evaluation-200k": {
    "lp": 1099.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-lite-phase-1-evaluation-5k": {
    "lp": 32.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-lite-phase-1-evaluation-10k": {
    "lp": 59.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-lite-phase-1-evaluation-25k": {
    "lp": 139.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-lite-phase-1-evaluation-50k": {
    "lp": 229.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-lite-phase-1-evaluation-100k": {
    "lp": 399.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundednext-stellar-lite-phase-1-evaluation-200k": {
    "lp": 798.99,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-intraday-evaluation-25k": {
    "mc": "2",
    "lp": 99,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-intraday-evaluation-50k": {
    "mc": "5",
    "lp": 124,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-intraday-evaluation-100k": {
    "mc": "10",
    "lp": 248,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-intraday-evaluation-150k": {
    "mc": "15",
    "lp": 398,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-eod-evaluation-25k": {
    "mc": "2",
    "lp": 124,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-eod-evaluation-50k": {
    "mc": "5",
    "lp": 174,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-eod-evaluation-100k": {
    "mc": "10",
    "lp": 298,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-quick-pay-eod-evaluation-150k": {
    "mc": "15",
    "lp": 440,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-fast-pass-evaluation-25k": {
    "mc": "2",
    "lp": 173,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-fast-pass-evaluation-50k": {
    "lp": 248,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-fast-pass-evaluation-100k": {
    "lp": 498,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-fast-pass-evaluation-150k": {
    "lp": 725,
    "bm": "monthly",
    "af": 0,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "tradeday-fast-pass-funded-25k": {
    "mc": "2"
  },
  "tradeday-quick-pay-funded-25k": {
    "mc": "2"
  },
  "tradeday-quick-pay-funded-50k": {
    "mc": "5"
  },
  "tradeday-quick-pay-funded-100k": {
    "mc": "10"
  },
  "tradeday-quick-pay-funded-150k": {
    "mc": "15"
  },
  "earn2trade-trader-career-path-evaluation-25k": {
    "mc": "3",
    "lp": 150,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "earn2trade-trader-career-path-evaluation-50k": {
    "mc": "6",
    "lp": 190,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "earn2trade-trader-career-path-evaluation-100k": {
    "mc": "12",
    "lp": 350,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "earn2trade-gauntlet-mini-evaluation-50k": {
    "mc": "6",
    "lp": 170,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "earn2trade-gauntlet-mini-evaluation-100k": {
    "mc": "12",
    "lp": 315,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "earn2trade-gauntlet-mini-evaluation-150k": {
    "mc": "15",
    "lp": 375,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "earn2trade-gauntlet-mini-evaluation-200k": {
    "mc": "16",
    "lp": 550,
    "vc": "Oct 23, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-1-trailing-evaluation-25k": {
    "mc": "3",
    "lp": 145,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-1-trailing-evaluation-50k": {
    "mc": "7",
    "lp": 175,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-1-trailing-evaluation-100k": {
    "mc": "12",
    "lp": 215,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-1-trailing-evaluation-150k": {
    "mc": "15",
    "lp": 325,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-1-trailing-funded-25k": {
    "mc": "3"
  },
  "bulenox-option-1-trailing-funded-50k": {
    "mc": "7"
  },
  "bulenox-option-1-trailing-funded-100k": {
    "mc": "12"
  },
  "bulenox-option-1-trailing-funded-150k": {
    "mc": "15"
  },
  "bulenox-option-2-eod-evaluation-25k": {
    "mc": "3",
    "lp": 145,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-2-eod-evaluation-50k": {
    "mc": "7",
    "lp": 175,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-2-eod-evaluation-100k": {
    "mc": "12",
    "lp": 215,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-2-eod-evaluation-150k": {
    "mc": "15",
    "lp": 325,
    "vc": "Oct 24, 2026",
    "pc": "Nov 17, 2026"
  },
  "bulenox-option-2-eod-funded-25k": {
    "mc": "3"
  },
  "bulenox-option-2-eod-funded-50k": {
    "mc": "7"
  },
  "bulenox-option-2-eod-funded-100k": {
    "mc": "12"
  },
  "bulenox-option-2-eod-funded-150k": {
    "mc": "15"
  },
  "ftmo-2-step-challenge-evaluation-10k": {
    "lp": 1000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-2-step-challenge-evaluation-25k": {
    "lp": 2500,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-2-step-challenge-evaluation-50k": {
    "lp": 5000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-2-step-challenge-evaluation-100k": {
    "lp": 10000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-2-step-challenge-evaluation-200k": {
    "lp": 20000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-1-step-evaluation-10k": {
    "lp": 1000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-1-step-evaluation-25k": {
    "lp": 2500,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-1-step-evaluation-50k": {
    "lp": 5000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-1-step-evaluation-100k": {
    "lp": 10000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-1-step-evaluation-200k": {
    "lp": 20000,
    "bm": "monthly",
    "af": 0,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-growth-evaluation-50k": {
    "mc": "5",
    "lp": 119,
    "bm": "monthly",
    "af": 0,
    "rf": 109,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-growth-evaluation-100k": {
    "mc": "10",
    "lp": 169,
    "bm": "monthly",
    "af": 0,
    "rf": 159,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-growth-evaluation-150k": {
    "mc": "15",
    "lp": 229,
    "bm": "monthly",
    "af": 0,
    "rf": 219,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-pro-evaluation-50k": {
    "mc": "5",
    "lp": 139,
    "bm": "monthly",
    "af": 0,
    "rf": 129,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-pro-evaluation-100k": {
    "mc": "10",
    "lp": 199,
    "bm": "monthly",
    "af": 0,
    "rf": 189,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-pro-evaluation-150k": {
    "mc": "15",
    "lp": 269,
    "bm": "monthly",
    "af": 0,
    "rf": 259,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "ftmo-growth-funded-50k": {
    "mc": "5"
  },
  "ftmo-growth-funded-100k": {
    "mc": "10"
  },
  "ftmo-growth-funded-150k": {
    "mc": "15"
  },
  "ftmo-pro-funded-50k": {
    "mc": "5"
  },
  "ftmo-pro-funded-100k": {
    "mc": "10"
  },
  "ftmo-pro-funded-150k": {
    "mc": "15"
  },
  "the5ers-high-stakes-new-step-1-evaluation-2-5k": {
    "lp": 19,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-new-step-1-evaluation-5k": {
    "lp": 35,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-new-step-1-evaluation-10k": {
    "lp": 69,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-new-step-1-evaluation-25k": {
    "lp": 176,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-new-step-1-evaluation-50k": {
    "lp": 249,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-new-step-1-evaluation-100k": {
    "lp": 405,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-classic-step-1-evaluation-2-5k": {
    "lp": 22,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-classic-step-1-evaluation-5k": {
    "lp": 39,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-classic-step-1-evaluation-10k": {
    "lp": 78,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-classic-step-1-evaluation-25k": {
    "lp": 195,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-classic-step-1-evaluation-50k": {
    "lp": 279,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-high-stakes-classic-step-1-evaluation-100k": {
    "lp": 455,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-hyper-growth-evaluation-5k": {
    "lp": 260,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-hyper-growth-evaluation-10k": {
    "lp": 450,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-hyper-growth-evaluation-20k": {
    "lp": 850,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-pro-growth-evaluation-5k": {
    "lp": 52,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-pro-growth-evaluation-10k": {
    "lp": 98,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-pro-growth-evaluation-20k": {
    "lp": 189,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-pro-growth-evaluation-50k": {
    "lp": 329,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-bootcamp-step-1-evaluation-5k": {
    "lp": 22,
    "bm": "monthly",
    "af": 50,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-bootcamp-step-1-evaluation-25k": {
    "lp": 95,
    "bm": "monthly",
    "af": 205,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "the5ers-bootcamp-step-1-evaluation-100k": {
    "lp": 225,
    "bm": "monthly",
    "af": 350,
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-standard-evaluation-5k": {
    "lp": 40,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-nano-evaluation-5k": {
    "lp": 26.66,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-standard-phase-1-evaluation-5k": {
    "lp": 32,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-standard-evaluation-10k": {
    "lp": 66,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-nano-evaluation-10k": {
    "lp": 38.66,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-standard-phase-1-evaluation-10k": {
    "lp": 75,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-standard-evaluation-25k": {
    "lp": 134,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-nano-evaluation-25k": {
    "lp": 78.66,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-standard-phase-1-evaluation-25k": {
    "lp": 154,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-standard-evaluation-50k": {
    "lp": 200,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-nano-evaluation-50k": {
    "lp": 160,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-standard-phase-1-evaluation-50k": {
    "lp": 232,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-standard-evaluation-100k": {
    "lp": 398,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-nano-evaluation-100k": {
    "lp": 320,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-standard-phase-1-evaluation-100k": {
    "lp": 463,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-standard-evaluation-200k": {
    "lp": 736,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-1-step-nano-evaluation-200k": {
    "lp": 585,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-standard-phase-1-evaluation-200k": {
    "lp": 930,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "blue-guardian-2-step-nano-phase-1-evaluation-25k": {
    "lp": 66.66,
    "bm": "one_time",
    "vc": "Nov 1, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-5k": {
    "lp": 59,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-5k": {
    "lp": 59,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-5k": {
    "lp": 39,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-10k": {
    "lp": 89,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-10k": {
    "lp": 89,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-10k": {
    "lp": 59,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-15k": {
    "lp": 119,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-15k": {
    "lp": 119,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-15k": {
    "lp": 79,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-25k": {
    "lp": 199,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-25k": {
    "lp": 199,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-25k": {
    "lp": 149,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-50k": {
    "lp": 379,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-50k": {
    "lp": 379,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-50k": {
    "lp": 249,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-100k": {
    "lp": 549,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-100k": {
    "lp": 549,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-100k": {
    "lp": 399,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-200k": {
    "lp": 1049,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-200k": {
    "lp": 1049,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-200k": {
    "lp": 799,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-one-phase-evaluation-400k": {
    "lp": 2950,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-two-phase-standard-phase-1-evaluation-400k": {
    "lp": 2950,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-three-phase-phase-1-evaluation-400k": {
    "lp": 1599,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-lightning-evaluation-10k": {
    "lp": 59,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-lightning-evaluation-25k": {
    "lp": 149,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-lightning-evaluation-50k": {
    "lp": 249,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fxify-lightning-evaluation-100k": {
    "lp": 399,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-1-step-evaluation-5k": {
    "lp": 500,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-2-step-bright-phase-1-evaluation-5k": {
    "lp": 400,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-1-step-evaluation-10k": {
    "lp": 1000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-2-step-bright-phase-1-evaluation-10k": {
    "lp": 800,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-1-step-evaluation-25k": {
    "lp": 2500,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-2-step-bright-phase-1-evaluation-25k": {
    "lp": 2000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-1-step-evaluation-50k": {
    "lp": 5000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-2-step-bright-phase-1-evaluation-50k": {
    "lp": 4000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-1-step-evaluation-100k": {
    "lp": 10000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-2-step-bright-phase-1-evaluation-100k": {
    "lp": 8000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-1-step-evaluation-200k": {
    "lp": 20000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-2-step-bright-phase-1-evaluation-200k": {
    "lp": 16000,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-evaluation-25k": {
    "mc": "2",
    "lp": 130,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-funded-25k": {
    "mc": "2"
  },
  "brightfunded-brightplus-evaluation-25k": {
    "lp": 120,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-evaluation-50k": {
    "mc": "4",
    "lp": 190,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-funded-50k": {
    "mc": "4"
  },
  "brightfunded-brightplus-evaluation-50k": {
    "lp": 165,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-evaluation-100k": {
    "mc": "8",
    "lp": 340,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-funded-100k": {
    "mc": "8"
  },
  "brightfunded-brightplus-evaluation-100k": {
    "lp": 280,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-evaluation-150k": {
    "mc": "12",
    "lp": 460,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "brightfunded-brightcore-funded-150k": {
    "mc": "12"
  },
  "brightfunded-brightplus-evaluation-150k": {
    "lp": 380,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-1-step-flex-evaluation-5k": {
    "lp": 74,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-1-step-flex-evaluation-10k": {
    "lp": 111,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-1-step-flex-evaluation-25k": {
    "lp": 255,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-1-step-flex-evaluation-50k": {
    "lp": 353,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-1-step-flex-evaluation-100k": {
    "lp": 666,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-phase-1-evaluation-5k": {
    "lp": 39,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-phase-1-evaluation-10k": {
    "lp": 72,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-phase-1-evaluation-25k": {
    "lp": 195,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-phase-1-evaluation-50k": {
    "lp": 349,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-phase-1-evaluation-100k": {
    "lp": 652,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-pro-phase-1-evaluation-5k": {
    "lp": 29,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-pro-phase-1-evaluation-10k": {
    "lp": 55,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-pro-phase-1-evaluation-25k": {
    "lp": 145,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-pro-phase-1-evaluation-50k": {
    "lp": 249,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-pro-phase-1-evaluation-100k": {
    "lp": 466,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-flex-phase-1-evaluation-5k": {
    "lp": 35,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-flex-phase-1-evaluation-10k": {
    "lp": 64,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-flex-phase-1-evaluation-25k": {
    "lp": 175,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-flex-phase-1-evaluation-50k": {
    "lp": 299,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "fundingpips-2-step-flex-phase-1-evaluation-100k": {
    "lp": 555,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-5k": {
    "lp": 28,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-5k": {
    "lp": 48,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-10k": {
    "lp": 59,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-10k": {
    "lp": 88,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-25k": {
    "lp": 138,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-25k": {
    "lp": 188,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-50k": {
    "lp": 218,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-50k": {
    "lp": 288,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-100k": {
    "lp": 468,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-100k": {
    "lp": 488,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-200k": {
    "lp": 949,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-200k": {
    "lp": 798,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-400k": {
    "lp": 1999,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-400k": {
    "lp": 1598,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-pro-evaluation-500k": {
    "lp": 2469,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "e8-markets-e8-one-evaluation-500k": {
    "lp": 1998,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-1-step-express-evaluation-10k": {
    "lp": 99,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-1-step-express-evaluation-25k": {
    "lp": 199,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-1-step-express-evaluation-50k": {
    "lp": 349,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-1-step-express-evaluation-100k": {
    "lp": 549,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-1-step-express-evaluation-200k": {
    "lp": 999,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-2-step-classic-phase-1-evaluation-10k": {
    "lp": 89,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-2-step-classic-phase-1-evaluation-25k": {
    "lp": 169,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-2-step-classic-phase-1-evaluation-50k": {
    "lp": 319,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-2-step-classic-phase-1-evaluation-100k": {
    "lp": 549,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-pass-now-pay-later-evaluation-25k": {
    "lp": 4,
    "bm": "monthly",
    "af": 165,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-pass-now-pay-later-evaluation-50k": {
    "lp": 4,
    "bm": "monthly",
    "af": 315,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "funded-trading-plus-pass-now-pay-later-evaluation-100k": {
    "lp": 4,
    "bm": "monthly",
    "af": 545,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-6-phase-1-evaluation-5k": {
    "lp": 27,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-8-phase-1-evaluation-5k": {
    "lp": 37,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-swing-phase-1-evaluation-5k": {
    "lp": 70,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-6-phase-1-evaluation-10k": {
    "lp": 47,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-8-phase-1-evaluation-10k": {
    "lp": 57,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-swing-phase-1-evaluation-10k": {
    "lp": 147,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-6-phase-1-evaluation-25k": {
    "lp": 117,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-8-phase-1-evaluation-25k": {
    "lp": 177,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-swing-phase-1-evaluation-25k": {
    "lp": 247,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-6-phase-1-evaluation-50k": {
    "lp": 217,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-8-phase-1-evaluation-50k": {
    "lp": 297,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-swing-phase-1-evaluation-50k": {
    "lp": 357,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-6-phase-1-evaluation-100k": {
    "lp": 397,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-8-phase-1-evaluation-100k": {
    "lp": 527,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-swing-phase-1-evaluation-100k": {
    "lp": 577,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-6-phase-1-evaluation-200k": {
    "lp": 797,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-alpha-pro-8-phase-1-evaluation-200k": {
    "lp": 997,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "alpha-capital-group-swing-phase-1-evaluation-200k": {
    "lp": 1097,
    "bm": "one_time",
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-1-step-evaluation-50k": {
    "mc": "8",
    "lp": 207,
    "bm": "monthly",
    "af": 177,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-1-step-funded-50k": {
    "mc": "8"
  },
  "elite-trader-funding-1-step-evaluation-100k": {
    "mc": "14",
    "lp": 257,
    "bm": "monthly",
    "af": 247,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-1-step-funded-100k": {
    "mc": "14"
  },
  "elite-trader-funding-1-step-evaluation-250k": {
    "mc": "24"
  },
  "elite-trader-funding-1-step-funded-250k": {
    "mc": "24"
  },
  "elite-trader-funding-end-of-day-evaluation-50k": {
    "mc": "8",
    "lp": 347,
    "bm": "monthly",
    "af": 177,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-end-of-day-funded-50k": {
    "mc": "8"
  },
  "elite-trader-funding-end-of-day-evaluation-100k": {
    "mc": "14",
    "lp": 487,
    "bm": "monthly",
    "af": 257,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-end-of-day-funded-100k": {
    "mc": "14"
  },
  "elite-trader-funding-static-evaluation-10k": {
    "mc": "1",
    "lp": 147,
    "bm": "monthly",
    "af": 177,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-static-funded-10k": {
    "mc": "1"
  },
  "elite-trader-funding-static-evaluation-25k": {
    "mc": "2",
    "lp": 277,
    "bm": "monthly",
    "af": 177,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-static-funded-25k": {
    "mc": "2"
  },
  "elite-trader-funding-static-evaluation-50k": {
    "mc": "4",
    "lp": 497,
    "bm": "monthly",
    "af": 177,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-static-funded-50k": {
    "mc": "4"
  },
  "elite-trader-funding-diamond-hands-evaluation-100k": {
    "mc": "2",
    "lp": 397,
    "bm": "monthly",
    "af": 307,
    "rf": 47,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "elite-trader-funding-diamond-hands-funded-100k": {
    "mc": "2"
  },
  "elite-trader-funding-fast-track-eod-evaluation-10k": {
    "mc": "1"
  },
  "elite-trader-funding-fast-track-eod-funded-10k": {
    "mc": "1"
  },
  "elite-trader-funding-fast-track-static-evaluation-10k": {
    "mc": "1"
  },
  "elite-trader-funding-fast-track-static-funded-10k": {
    "mc": "1"
  },
  "elite-trader-funding-direct-to-funded-funded-10k": {
    "mc": "2"
  },
  "elite-trader-funding-direct-to-funded-funded-50k": {
    "mc": "5"
  },
  "elite-trader-funding-direct-to-funded-funded-100k": {
    "mc": "3"
  },
  "top-one-futures-elite-daily-evaluation-25k": {
    "mc": "1"
  },
  "top-one-futures-elite-daily-funded-25k": {
    "mc": "1"
  },
  "top-one-futures-elite-daily-evaluation-50k": {
    "mc": "3"
  },
  "top-one-futures-elite-daily-funded-50k": {
    "mc": "3"
  },
  "top-one-futures-elite-daily-evaluation-100k": {
    "mc": "5"
  },
  "top-one-futures-elite-daily-funded-100k": {
    "mc": "5"
  },
  "top-one-futures-elite-daily-evaluation-150k": {
    "mc": "7"
  },
  "top-one-futures-elite-daily-funded-150k": {
    "mc": "7"
  },
  "top-one-futures-elite-access-evaluation-25k": {
    "mc": "1",
    "lp": 139,
    "bm": "monthly",
    "af": 139,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "top-one-futures-elite-access-funded-25k": {
    "mc": "1"
  },
  "top-one-futures-elite-access-evaluation-50k": {
    "mc": "3",
    "lp": 189,
    "bm": "monthly",
    "af": 189,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "top-one-futures-elite-access-funded-50k": {
    "mc": "3"
  },
  "top-one-futures-elite-access-evaluation-100k": {
    "mc": "5",
    "lp": 259,
    "bm": "monthly",
    "af": 259,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "top-one-futures-elite-access-funded-100k": {
    "mc": "5"
  },
  "top-one-futures-elite-access-evaluation-150k": {
    "mc": "7",
    "lp": 359,
    "bm": "monthly",
    "af": 359,
    "vc": "Nov 2, 2026",
    "pc": "Nov 17, 2026"
  },
  "top-one-futures-elite-access-funded-150k": {
    "mc": "7"
  },
  "top-one-futures-instant-sim-funded-funded-25k": {
    "mc": "1"
  },
  "top-one-futures-instant-sim-funded-funded-50k": {
    "mc": "3"
  },
  "top-one-futures-instant-sim-funded-funded-100k": {
    "mc": "5"
  },
  "top-one-futures-instant-sim-funded-funded-150k": {
    "mc": "7"
  },
  "top-one-futures-ignite-funded-25k": {
    "mc": "1"
  },
  "top-one-futures-ignite-funded-50k": {
    "mc": "3"
  },
  "top-one-futures-ignite-funded-100k": {
    "mc": "5"
  },
  "top-one-futures-ignite-funded-150k": {
    "mc": "7"
  },
  "vest-markets-1-step-evaluation-1k": {
    "lp": 22,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-1-step-evaluation-5k": {
    "lp": 90,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-1-step-evaluation-10k": {
    "lp": 180,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-1-step-evaluation-25k": {
    "lp": 430,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-1-step-evaluation-50k": {
    "lp": 850,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-1-step-evaluation-100k": {
    "lp": 1790,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-500": {
    "lp": 10,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-1k": {
    "lp": 40,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-2-5k": {
    "lp": 100,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-5k": {
    "lp": 200,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-10k": {
    "lp": 400,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-25k": {
    "lp": 1000,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-50k": {
    "lp": 2000,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "vest-markets-instant-funded-100k": {
    "lp": 4000,
    "bm": "one_time",
    "af": 0,
    "vc": "Nov 30, 2026",
    "pc": "Nov 30, 2026"
  },
  "myfundedperps-select-evaluation-10k": {
    "lp": 40,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-select-evaluation-25k": {
    "lp": 100,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-select-evaluation-50k": {
    "lp": 190,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-select-evaluation-100k": {
    "lp": 360,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-elite-evaluation-5k": {
    "lp": 49,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-elite-evaluation-10k": {
    "lp": 95,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-elite-evaluation-25k": {
    "lp": 249,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "myfundedperps-elite-evaluation-50k": {
    "lp": 495,
    "bm": "one_time",
    "vc": "Dec 1, 2026",
    "pc": "Dec 1, 2026"
  },
  "tradeify-perps-limitless-evaluation-5k": {
    "lp": 66,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-evaluation-10k": {
    "lp": 129,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-evaluation-25k": {
    "lp": 318,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-evaluation-50k": {
    "lp": 644,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-50-consistency-add-on-evaluation-5k": {
    "lp": 54,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-50-consistency-add-on-evaluation-10k": {
    "lp": 105,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-50-consistency-add-on-evaluation-25k": {
    "lp": 272,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "tradeify-perps-limitless-50-consistency-add-on-evaluation-50k": {
    "lp": 552,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 4, 2026",
    "pc": "Dec 4, 2026"
  },
  "city-traders-imperium-1-step-evaluation-2-5k": {
    "lp": 29,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-1-step-evaluation-5k": {
    "lp": 49,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-1-step-evaluation-10k": {
    "lp": 79,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-1-step-evaluation-25k": {
    "lp": 159,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-1-step-evaluation-50k": {
    "lp": 299,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-1-step-evaluation-100k": {
    "lp": 449,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-2-step-phase-1-evaluation-2-5k": {
    "lp": 39,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-2-step-phase-1-evaluation-5k": {
    "lp": 59,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-2-step-phase-1-evaluation-10k": {
    "lp": 99,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-2-step-phase-1-evaluation-25k": {
    "lp": 199,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-2-step-phase-1-evaluation-50k": {
    "lp": 329,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-2-step-phase-1-evaluation-100k": {
    "lp": 549,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-direct-funding-funded-5k": {
    "lp": 229,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-direct-funding-funded-10k": {
    "lp": 399,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-direct-funding-funded-20k": {
    "lp": 999,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-direct-funding-funded-40k": {
    "lp": 1999,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "city-traders-imperium-direct-funding-funded-80k": {
    "lp": 3999,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-1-step-prime-evaluation-5k": {
    "lp": 49,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-1-step-prime-evaluation-10k": {
    "lp": 89,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-1-step-prime-evaluation-25k": {
    "lp": 199,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-1-step-prime-evaluation-50k": {
    "lp": 329,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-1-step-prime-evaluation-100k": {
    "lp": 549,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-1-step-prime-evaluation-200k": {
    "lp": 1109,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-prime-phase-1-evaluation-5k": {
    "lp": 35,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-prime-phase-1-evaluation-10k": {
    "lp": 69,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-prime-phase-1-evaluation-25k": {
    "lp": 159,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-prime-phase-1-evaluation-50k": {
    "lp": 289,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-prime-phase-1-evaluation-100k": {
    "lp": 519,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-prime-phase-1-evaluation-200k": {
    "lp": 1039,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-lite-phase-1-evaluation-5k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-2-step-lite-phase-1-evaluation-10k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-2-step-lite-phase-1-evaluation-25k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-2-step-lite-phase-1-evaluation-50k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-2-step-lite-phase-1-evaluation-100k": {
    "lp": 399,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hola-prime-2-step-lite-phase-1-evaluation-200k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-direct-funded-5k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-direct-funded-10k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-direct-funded-25k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-direct-funded-50k": {
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hola-prime-direct-funded-100k": {
    "lp": 1259,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-classic-evaluation-5k": {
    "lp": 45,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-classic-evaluation-10k": {
    "lp": 85,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-classic-evaluation-25k": {
    "lp": 215,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-classic-evaluation-50k": {
    "lp": 400,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-classic-evaluation-100k": {
    "lp": 800,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-pro-evaluation-5k": {
    "lp": 33,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-pro-evaluation-10k": {
    "lp": 65,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-pro-evaluation-25k": {
    "lp": 150,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-pro-evaluation-50k": {
    "lp": 280,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-pro-evaluation-100k": {
    "lp": 545,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-pro-evaluation-200k": {
    "lp": 1090,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-turbo-evaluation-5k": {
    "lp": 20,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-turbo-evaluation-10k": {
    "lp": 40,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-turbo-evaluation-25k": {
    "lp": 95,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-turbo-evaluation-50k": {
    "lp": 180,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-turbo-evaluation-100k": {
    "lp": 330,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "breakout-1-step-turbo-evaluation-200k": {
    "lp": 660,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-evaluation-25k": {
    "mc": "4",
    "bm": "monthly",
    "af": 0,
    "rf": 79,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-funded-25k": {
    "mc": "4"
  },
  "blusky-trading-propel-evaluation-50k": {
    "mc": "5",
    "bm": "monthly",
    "af": 0,
    "rf": 89,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-funded-50k": {
    "mc": "5"
  },
  "blusky-trading-propel-evaluation-100k": {
    "mc": "10",
    "bm": "monthly",
    "af": 0,
    "rf": 99,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-funded-100k": {
    "mc": "10"
  },
  "blusky-trading-propel-evaluation-150k": {
    "mc": "1",
    "bm": "monthly",
    "af": 0,
    "rf": 109,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-funded-150k": {
    "mc": "1"
  },
  "blusky-trading-propel-evaluation-200k": {
    "mc": "2",
    "bm": "monthly",
    "af": 0,
    "rf": 149,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-funded-200k": {
    "mc": "2"
  },
  "blusky-trading-propel-evaluation-300k": {
    "mc": "5",
    "bm": "monthly",
    "af": 0,
    "rf": 199,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-propel-funded-300k": {
    "mc": "5"
  },
  "blusky-trading-launch-evaluation-50k": {
    "mc": "5",
    "bm": "monthly",
    "af": 99,
    "rf": 49,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-launch-funded-50k": {
    "mc": "5"
  },
  "blusky-trading-launch-evaluation-100k": {
    "mc": "10",
    "bm": "monthly",
    "af": 149,
    "rf": 59,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-launch-funded-100k": {
    "mc": "10"
  },
  "blusky-trading-launch-evaluation-200k": {
    "mc": "2",
    "bm": "monthly",
    "af": 179,
    "rf": 69,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "blusky-trading-launch-funded-200k": {
    "mc": "2"
  },
  "rebelsfunding-rf-gold-evaluation-5k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-silver-phase-1-evaluation-5k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-bronze-phase-1-evaluation-5k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-gold-evaluation-10k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-silver-phase-1-evaluation-10k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-bronze-phase-1-evaluation-10k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-gold-evaluation-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-silver-phase-1-evaluation-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-bronze-phase-1-evaluation-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-gold-evaluation-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-silver-phase-1-evaluation-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-bronze-phase-1-evaluation-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-gold-evaluation-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-silver-phase-1-evaluation-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-bronze-phase-1-evaluation-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-gold-evaluation-160k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-silver-phase-1-evaluation-160k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-bronze-phase-1-evaluation-160k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-diamond-evaluation-5k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-diamond-evaluation-10k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "rebelsfunding-rf-diamond-evaluation-20k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-1-step-evaluation-10k": {
    "lp": 200,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "lark-funding-3-step-phase-1-evaluation-10k": {
    "lp": 105,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "lark-funding-1-step-evaluation-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-3-step-phase-1-evaluation-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-1-step-evaluation-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-3-step-phase-1-evaluation-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-1-step-evaluation-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-3-step-phase-1-evaluation-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-1-step-evaluation-200k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-3-step-phase-1-evaluation-200k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-1-step-max-evaluation-10k": {
    "lp": 99,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "lark-funding-1-step-max-evaluation-25k": {
    "lp": 249,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "lark-funding-1-step-max-evaluation-50k": {
    "lp": 389,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "lark-funding-1-step-max-evaluation-100k": {
    "lp": 599,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "lark-funding-instant-funded-5k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-instant-funded-10k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-instant-funded-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-instant-funded-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "lark-funding-instant-funded-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-core-evaluation-2-5k": {
    "lp": 9,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-core-evaluation-5k": {
    "lp": 19,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-core-evaluation-10k": {
    "lp": 39,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-core-evaluation-25k": {
    "lp": 99,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-core-evaluation-50k": {
    "lp": 189,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-core-evaluation-100k": {
    "lp": 349,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-one-step-evaluation-5k": {
    "lp": 69,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-one-step-evaluation-10k": {
    "lp": 129,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-one-step-evaluation-25k": {
    "lp": 299,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-one-step-evaluation-50k": {
    "lp": 499,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-one-step-evaluation-100k": {
    "lp": 749,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-one-step-evaluation-200k": {
    "lp": 1299,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-two-step-phase-1-evaluation-5k": {
    "lp": 59,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-two-step-phase-1-evaluation-10k": {
    "lp": 119,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-two-step-phase-1-evaluation-25k": {
    "lp": 249,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-two-step-phase-1-evaluation-50k": {
    "lp": 379,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-two-step-phase-1-evaluation-100k": {
    "lp": 579,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-two-step-phase-1-evaluation-200k": {
    "lp": 969,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-instant-funded-5k": {
    "lp": 169,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-instant-funded-10k": {
    "lp": 319,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-instant-funded-25k": {
    "lp": 699,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-instant-funded-50k": {
    "lp": 1399,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "hyrotrader-hyro-instant-funded-100k": {
    "lp": 2799,
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026",
    "pc": "Dec 21, 2026"
  },
  "fundingpips-1-step-labs-001-evaluation-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "brightfunded-instant-funded-5k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "brightfunded-instant-funded-10k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "brightfunded-instant-funded-25k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "brightfunded-instant-funded-50k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  },
  "brightfunded-instant-funded-100k": {
    "bm": "one_time",
    "af": 0,
    "vc": "Dec 21, 2026"
  }
};
