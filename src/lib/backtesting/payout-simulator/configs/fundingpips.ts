import type { FirmPayoutConfigDef } from "../types";

export const FUNDINGPIPS_CONFIG: FirmPayoutConfigDef = {
  firmId: "fundingpips",
  firmName: "FundingPips",
  verified: true,
  checkedDate: "2026-12-23",
  sourceUrl: "https://help.fundingpips.com/hc/en-us/articles/34501809112081-2-Step-Standard",
  steps: [
    { kind: "eligibility", label: "Reward Eligibility", subtitle: "Verify cycle, profitable days, and consistency." },
    { kind: "amount", label: "Reward Amount", subtitle: "1% min for Card/Crypto; $500 min for Rise/Bank." },
    { kind: "method", label: "Reward Method", subtitle: "Simulated Card, Crypto (ERC20), Rise, Bank, or Buy with Reward." },
    { kind: "review", label: "Claim Summary", subtitle: "Confirm balance after reward and remaining room." },
    { kind: "status", label: "Processing", subtitle: "1 to 3 working days to process." },
  ],
  methods: [
    {
      id: "fp-card",
      label: "Card (Standard / Pay to Card)",
      description: "Simulated card payout (1% minimum). No card number, expiry, or CVV collected.",
      minPctOfAccount: 1,
      status: "verified",
    },
    {
      id: "fp-crypto",
      label: "Crypto (USDT / USDC · ERC20)",
      description: "Simulated ERC20 payout (1% minimum). No wallet address collected.",
      minPctOfAccount: 1,
      status: "verified",
    },
    {
      id: "fp-rise",
      label: "Rise",
      description: "Simulated Rise payout ($500 minimum). No email, ID, or KYC collected.",
      minUsd: 500,
      status: "verified",
    },
    {
      id: "fp-bank",
      label: "Bank Transfer",
      description: "Simulated local bank transfer ($500 minimum). No bank details collected.",
      minUsd: 500,
      status: "verified",
    },
    {
      id: "fp-buy-eval",
      label: "Buy with Reward",
      description: "Simulated option to apply your reward toward a new evaluation.",
      status: "verified",
    },
  ],
  statuses: [
    {
      id: "requested",
      label: "Claim Submitted",
      description: "Reward request received and queued for review.",
      waitMs: 1000 * 60 * 15,
      waitLabel: "~15 min",
    },
    {
      id: "under_review",
      label: "Under Review",
      description: "Trading rules, news windows (±5 min), and consistency checked.",
      waitMs: 1000 * 60 * 60 * 24,
      waitLabel: "1–3 working days",
    },
    {
      id: "approved",
      label: "Approved",
      description: "Reward approved and sent to selected payout method.",
      waitMs: 1000 * 60 * 60 * 24,
      waitLabel: "Up to 3 working days",
    },
    {
      id: "paid",
      label: "Paid",
      description: "Simulated Reward paid out.",
      waitMs: 0,
      waitLabel: "Complete",
    },
  ],
  resolveRules: ({ planName, sizeLabel, startingBalance, maxDrawdown, purchaseSplitPct }) => {
    const pl = planName.toLowerCase();
    const isZero = pl.includes("zero");
    const isOnDemand = pl.includes("on demand") || pl.includes("on-demand");
    const isWeekly = pl.includes("weekly") && !pl.includes("bi");
    const isLabs = pl.includes("labs");

    const splitPct = isZero
      ? 95
      : isLabs
        ? 85
        : isOnDemand
          ? 100
          : isWeekly
            ? 60
            : (purchaseSplitPct ?? 80);

    const effectiveDd =
      maxDrawdown > 0
        ? maxDrawdown
        : isZero
          ? Math.round(startingBalance * 0.05)
          : Math.round(startingBalance * 0.1);
    const floor = startingBalance - effectiveDd;
    const minGross = Math.max(50, Math.round(startingBalance * 0.01));
    const bufferAboveStart = isZero ? Math.round(startingBalance * 0.03) : 0;

    return {
      firmId: "fundingpips",
      firmName: "FundingPips",
      planId: isZero ? "zero" : isLabs ? "labs" : "2-step-standard",
      planName: planName || (isZero ? "Zero" : "2-Step Standard"),
      sizeLabel,
      startingBalance,
      initialMaxDrawdown: effectiveDd,
      initialMllFloor: floor,
      mllAfterPayout: floor,
      mllAfterPayoutNote: isZero
        ? "5% trailing (live) locks at starting balance once equity hits +5%; does not reset after Reward."
        : `Static MLL stays at $${floor.toLocaleString("en-US")}.`,
      mllLocksOnPayout: false,
      traderSplitPct: splitPct,
      liveFundSplitPct: 0,
      liveFundCapUsd: null,
      firmSplitPct: 100 - splitPct,
      splitSourceNote: isZero
        ? "95% Bi-Weekly Reward split on FundingPips Zero."
        : isWeekly
          ? "60% Weekly split (every 7 calendar days)."
          : isOnDemand
            ? "100% On-Demand split (35% consistency + 7 days ≥0.5%)."
            : `${splitPct}/${100 - splitPct} Bi-Weekly split (every 14 calendar days).`,
      bufferAboveStart,
      keepBufferOnWithdrawal: bufferAboveStart > 0,
      minPayoutGross: minGross,
      minPayoutNote: `1% minimum ($${minGross.toLocaleString("en-US")}) for Card/Crypto; $500 min for Rise/Bank.`,
      maxPayoutGross: null,
      maxPayoutPctOfProfit: null,
      minProfitGoal: 0,
      minQualifyingDays: isZero ? 7 : isOnDemand ? 7 : 0,
      minDayProfitUsd: isZero
        ? Math.round(startingBalance * 0.0025 * 100) / 100
        : isOnDemand
          ? Math.round(startingBalance * 0.005 * 100) / 100
          : 0,
      consistencyPct: isZero ? 15 : isOnDemand ? 35 : null,
      consistencyExactIsOver: false,
      minCalendarDaysBetween: isZero ? 14 : isWeekly ? 7 : isOnDemand ? 0 : isLabs ? 1 : 14,
      payoutWindowLabel: isZero
        ? "Bi-Weekly (every 14 calendar days)"
        : isWeekly
          ? "Weekly (every 7 calendar days)"
          : isOnDemand
            ? "On Demand (once criteria met)"
            : isLabs
              ? "Daily cycle"
              : "Bi-Weekly (every 14 calendar days)",
      processingLabel: "1 to 3 working days",
      processingStatus: "verified",
      requiresFlatAccount: false,
      requiresFlatStatus: "unverified",
      maxSimPayouts: null,
      lifetimeCapUsd: null,
      sourceUrl: isZero
        ? "https://help.fundingpips.com/hc/en-us/articles/34502157694865-FundingPips-Zero"
        : "https://help.fundingpips.com/hc/en-us/articles/34501809112081-2-Step-Standard",
      checkedDate: "2026-12-23",
      unverifiedNotes: [
        "Flat account requirement is not explicitly confirmed on the reward methods page (unverified, never blocks).",
      ],
      denialOptions: [
        {
          id: "fp-news",
          label: "High-impact news window (±5 min)",
          reason: "Trades opened or closed within 5 minutes of high-impact news or speeches have profits deducted.",
        },
        {
          id: "fp-consistency",
          label: "Consistency score exceeded",
          reason: isZero
            ? "Biggest winning day exceeded 15% of total profit on FundingPips Zero."
            : "Biggest winning day exceeded 35% of total profit on On-Demand.",
        },
        {
          id: "fp-dd",
          label: "Max loss / daily loss breach",
          reason: "Account breached max loss or daily loss limit during review.",
        },
      ],
    };
  },
};
