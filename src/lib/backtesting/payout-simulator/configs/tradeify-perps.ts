import type { FirmPayoutConfigDef } from "../types";

export const TRADEIFY_PERPS_CONFIG: FirmPayoutConfigDef = {
  firmId: "tradeify-perps",
  firmName: "Tradeify Perps",
  verified: true,
  checkedDate: "2026-12-22",
  sourceUrl: "https://help.tradeifyperps.co/en/articles/18320690-payouts-and-rewards",
  steps: [
    { kind: "eligibility", label: "Reward Check", subtitle: "Verify flat account, compliance, and minimum." },
    { kind: "amount", label: "Reward Amount", subtitle: "80% to you · 10% Live Fund · 10% firm." },
    { kind: "method", label: "Payout Rail", subtitle: "Simulated payout destination (no account details)." },
    { kind: "review", label: "Confirm Reward", subtitle: "Confirm your post-reward balance and static floor." },
    { kind: "status", label: "Review Timeline", subtitle: "Typical review time is ~24 hours." },
  ],
  methods: [
    {
      id: "tp-rise",
      label: "Rise (Bank / Crypto)",
      description: "Simulated reward payout via Rise. No credentials or ID collected.",
      status: "verified",
    },
    {
      id: "tp-plane",
      label: "Plane",
      description: "Simulated international reward transfer via Plane.",
      status: "unverified",
    },
  ],
  statuses: [
    {
      id: "requested",
      label: "Requested",
      description: "Reward request queued 24/7.",
      waitMs: 1000 * 60 * 10,
      waitLabel: "~10 min",
    },
    {
      id: "under_review",
      label: "In Review",
      description: "Automated & compliance check in progress (~24 hours).",
      waitMs: 1000 * 60 * 60 * 24,
      waitLabel: "~24 hours",
    },
    {
      id: "approved",
      label: "Approved",
      description: "80% reward approved; 10% routed to Live Fund (capped at $8,000).",
      waitMs: 1000 * 60 * 60 * 4,
      waitLabel: "~4 hours",
    },
    {
      id: "paid",
      label: "Paid",
      description: "Simulated reward paid out.",
      waitMs: 0,
      waitLabel: "Complete",
    },
  ],
  resolveRules: ({ planName, sizeLabel, startingBalance, maxDrawdown }) => {
    const effectiveDd = maxDrawdown > 0 ? maxDrawdown : Math.round(startingBalance * 0.05);
    const floor = startingBalance - effectiveDd;
    const minGross = startingBalance <= 5000 ? 50 : startingBalance <= 10000 ? 100 : 200;

    return {
      firmId: "tradeify-perps",
      firmName: "Tradeify Perps",
      planId: "limitless",
      planName: planName || "Limitless",
      sizeLabel,
      startingBalance,
      initialMaxDrawdown: effectiveDd,
      initialMllFloor: floor,
      mllAfterPayout: floor,
      mllAfterPayoutNote: `Static 5% floor stays at $${floor.toLocaleString("en-US")}.`,
      mllLocksOnPayout: false,
      traderSplitPct: 80,
      liveFundSplitPct: 10,
      liveFundCapUsd: 8000,
      firmSplitPct: 10,
      splitSourceNote: "80% Rewards + 10% Live Fund (capped at $8K → auto-Live 90/10) + 10% firm.",
      bufferAboveStart: 0,
      keepBufferOnWithdrawal: false,
      minPayoutGross: minGross,
      minPayoutNote: `$${minGross} gross minimum on ${sizeLabel}.`,
      maxPayoutGross: null,
      maxPayoutPctOfProfit: null,
      minProfitGoal: 0,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      consistencyPct: null,
      consistencyExactIsOver: false,
      minCalendarDaysBetween: 0,
      payoutWindowLabel: "On demand 24/7",
      processingLabel: "~24 hours review",
      processingStatus: "verified",
      requiresFlatAccount: true,
      requiresFlatStatus: "verified",
      maxSimPayouts: null,
      lifetimeCapUsd: null,
      sourceUrl: "https://help.tradeifyperps.co/en/articles/18320690-payouts-and-rewards",
      checkedDate: "2026-12-22",
      unverifiedNotes: [],
      denialOptions: [
        {
          id: "tp-not-flat",
          label: "Open position during review",
          reason: "Positions or resting orders remained open during reward check.",
        },
        {
          id: "tp-compliance",
          label: "Compliance / check-in failure",
          reason: "Reward denied following compliance review under Tradeify Perps rules.",
        },
      ],
    };
  },
};
