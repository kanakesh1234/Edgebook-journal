import type { FirmPayoutConfigDef } from "../types";

export const LUCID_TRADING_CONFIG: FirmPayoutConfigDef = {
  firmId: "lucid-trading",
  firmName: "Lucid Trading",
  verified: true,
  checkedDate: "2026-12-22",
  sourceUrl: "https://support.lucidtrading.com/en/articles/12890092-lucidpro-payouts",
  steps: [
    { kind: "eligibility", label: "Payout Objectives", subtitle: "Check profit goal, days, consistency, and buffer." },
    { kind: "amount", label: "Request Amount", subtitle: "90/10 split · $500 minimum." },
    { kind: "method", label: "Method", subtitle: "Simulated Lucid payout method (no bank login)." },
    { kind: "review", label: "Review & Agree", subtitle: "Check your locked MLL after payout before confirming." },
    { kind: "status", label: "Disbursement", subtitle: "Deducted in minutes; disbursed ≤2 business days." },
  ],
  methods: [
    {
      id: "lucid-plaid",
      label: "Plaid (US Instant Bank)",
      description: "Simulated US bank payout via Plaid. No bank login required.",
      status: "verified",
    },
    {
      id: "lucid-workmarket",
      label: "WorkMarket by ADP",
      description: "Simulated US & international bank/PayPal option via WorkMarket.",
      status: "verified",
    },
    {
      id: "lucid-echlon",
      label: "Echlon (Int'l Instant Bank)",
      description: "Simulated international instant bank option (staged rollout).",
      status: "verified",
    },
  ],
  statuses: [
    {
      id: "requested",
      label: "Requested",
      description: "Payout request submitted; profit deducted from account balance.",
      waitMs: 1000 * 60 * 5,
      waitLabel: "Minutes",
    },
    {
      id: "under_review",
      label: "Under Review",
      description: "Lucid verifies profit goal, buffer, consistency, and MLL lock.",
      waitMs: 1000 * 60 * 60 * 12,
      waitLabel: "~12 hours",
    },
    {
      id: "approved",
      label: "Approved",
      description: "Queued for disbursement via selected method.",
      waitMs: 1000 * 60 * 60 * 24,
      waitLabel: "≤2 business days",
    },
    {
      id: "paid",
      label: "Disbursed",
      description: "Simulated payout disbursed.",
      waitMs: 0,
      waitLabel: "Complete",
    },
  ],
  resolveRules: ({ planName, sizeLabel, startingBalance, maxDrawdown, payoutCountCompleted, floorAlreadyLocked }) => {
    const pl = planName.toLowerCase();
    const isFlex = pl.includes("flex");
    const isDirect = pl.includes("direct");
    const isDaily = pl.includes("daily");
    const k = Math.round(startingBalance / 1000);
    const nextNum = payoutCountCompleted + 1;

    const lockedMll = startingBalance + 100;
    const defaultDd = k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 3000 : 4500;
    const effectiveDd = maxDrawdown > 0 ? maxDrawdown : defaultDd;
    const initialFloor = startingBalance - effectiveDd;

    const bufferAboveStart = isFlex
      ? 0
      : isDirect
        ? k <= 25 ? 1100 : k <= 50 ? 2100 : k <= 100 ? 3600 : 5100
        : k <= 25 ? 1100 : k <= 50 ? 2100 : k <= 100 ? 3100 : 4600;

    const minProfitGoal = isFlex
      ? 0
      : isDirect
        ? nextNum === 1
          ? k <= 25 ? 1500 : k <= 50 ? 3000 : k <= 100 ? 6000 : 9000
          : k <= 25 ? 1250 : k <= 50 ? 2500 : k <= 100 ? 3500 : 4500
        : k <= 25 ? 250 : k <= 50 ? 500 : k <= 100 ? 750 : 1000;

    const maxPayoutGross = isFlex
      ? k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 3000 : 4000
      : isDirect
        ? nextNum <= 3
          ? k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 2500 : 3000
          : k <= 25 ? 1000 : k <= 50 ? 2500 : k <= 100 ? 3000 : 3500
        : nextNum === 1
          ? k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 2500 : 3000
          : k <= 25 ? 1500 : k <= 50 ? 2500 : k <= 100 ? 3000 : 3500;

    const minQualifyingDays = isFlex ? 5 : isDaily ? 1 : 0;
    const minDayProfitUsd = isFlex ? (k <= 25 ? 100 : k <= 50 ? 150 : k <= 100 ? 200 : 250) : 0;
    const consistencyPct = isDirect ? 20 : isFlex ? null : isDaily ? null : 40;

    const resolvedPlanId = isFlex ? "lucidflex" : isDirect ? "luciddirect" : isDaily ? "luciddaily" : "lucidpro";
    const resolvedPlanName = isFlex ? "LucidFlex" : isDirect ? "LucidDirect" : isDaily ? "LucidDaily" : "LucidPro";

    return {
      firmId: "lucid-trading",
      firmName: "Lucid Trading",
      planId: resolvedPlanId,
      planName: resolvedPlanName,
      sizeLabel,
      startingBalance,
      initialMaxDrawdown: effectiveDd,
      initialMllFloor: floorAlreadyLocked ? lockedMll : initialFloor,
      mllAfterPayout: lockedMll,
      mllAfterPayoutNote: isFlex
        ? `Moves to Locked MLL Balance ($${lockedMll.toLocaleString("en-US")}) upon payout request.`
        : `Locks at $${lockedMll.toLocaleString("en-US")} (initial + $100).`,
      mllLocksOnPayout: !floorAlreadyLocked,
      traderSplitPct: 90,
      liveFundSplitPct: 0,
      liveFundCapUsd: null,
      firmSplitPct: 10,
      splitSourceNote: "90/10 split.",
      bufferAboveStart,
      keepBufferOnWithdrawal: bufferAboveStart > 0,
      minPayoutGross: 500,
      minPayoutNote: "$500 minimum payout.",
      maxPayoutGross,
      maxPayoutPctOfProfit: isFlex ? 50 : null,
      minProfitGoal,
      minQualifyingDays,
      minDayProfitUsd,
      consistencyPct,
      consistencyExactIsOver: false,
      minCalendarDaysBetween: 0,
      payoutWindowLabel: "No fixed window; any day when eligible",
      processingLabel: "Deducted in mins; disbursed ≤2 business days",
      processingStatus: "verified",
      requiresFlatAccount: false,
      requiresFlatStatus: "unverified",
      maxSimPayouts: isFlex ? 5 : isDirect ? 5 : null,
      lifetimeCapUsd: null,
      sourceUrl: isFlex
        ? "https://support.lucidtrading.com/en/articles/12945815-lucidflex-drawdown"
        : isDirect
          ? "https://support.lucidtrading.com/en/articles/12890164-luciddirect-payout-objectives"
          : "https://support.lucidtrading.com/en/articles/12890092-lucidpro-payouts",
      checkedDate: "2026-12-22",
      unverifiedNotes: [
        "Flat account requirement before requesting payout is unverified and never blocks.",
        ...(resolvedPlanId === "lucidpro" ? ["No 3-day minimum on LucidPro official payout page; payout caps still apply."] : []),
      ],
      denialOptions: [
        ...(bufferAboveStart > 0
          ? [{
              id: "lucid-buffer",
              label: "Dropped into required buffer",
              reason: `Balance fell into required buffer ($${(startingBalance + bufferAboveStart).toLocaleString("en-US")}) during review.`,
            }]
          : []),
        {
          id: "lucid-goal",
          label: "Profit goal / consistency breach",
          reason: "A trade executed during review broke payout objectives.",
        },
      ],
    };
  },
};
