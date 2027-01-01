import type { FirmPayoutConfigDef } from "../types";

export const MYFUNDEDPERPS_CONFIG: FirmPayoutConfigDef = {
  firmId: "myfundedperps",
  firmName: "MyFundedPerps",
  verified: true,
  checkedDate: "2026-12-22",
  sourceUrl: "https://docs.myfundedperpetuals.com/guides/challenges-and-rules",
  steps: [
    { kind: "eligibility", label: "Account Check", subtitle: "Verify flat status, daily window, and profit." },
    { kind: "amount", label: "Withdrawal Amount", subtitle: "Gross cash minimum is $50." },
    { kind: "method", label: "Payout Method", subtitle: "Simulated Rise Cash or Store Credit (no login required)." },
    { kind: "review", label: "Review & Lock", subtitle: "Check your floor after withdrawal before confirming." },
    { kind: "status", label: "Request Status", subtitle: "Trading locks while a request is pending review." },
  ],
  methods: [
    {
      id: "mfp-rise-cash",
      label: "Rise Account (Cash)",
      description: "Simulated cash payout via Rise. No email, ID, or Rise login collected.",
      minUsd: 50,
      status: "verified",
    },
    {
      id: "mfp-store-credit",
      label: "Store Credit",
      description: "Simulated store credit ($0.01 min). Boost % conflicts across older sources — marked unverified.",
      minUsd: 0.01,
      status: "unverified",
    },
  ],
  statuses: [
    {
      id: "requested",
      label: "Requested",
      description: "Request submitted. Trading is locked while pending; cannot cancel.",
      waitMs: 1000 * 60 * 15,
      waitLabel: "Pending review",
    },
    {
      id: "under_review",
      label: "Compliance Review",
      description: "Account checked for flat status and high-impact news window fills (≥$50 profit flagged).",
      waitMs: 1000 * 60 * 60 * 12,
      waitLabel: "SLA unverified",
    },
    {
      id: "approved",
      label: "Approved",
      description: "Payout approved for dispatch (processing SLA is unverified).",
      waitMs: 1000 * 60 * 60 * 12,
      waitLabel: "SLA unverified",
    },
    {
      id: "paid",
      label: "Paid",
      description: "Simulated payout completed.",
      waitMs: 0,
      waitLabel: "Complete",
    },
  ],
  resolveRules: ({ planName, sizeLabel, startingBalance, maxDrawdown, purchaseSplitPct, floorAlreadyLocked }) => {
    const isElite = planName.toLowerCase().includes("elite");
    const ddPct = isElite ? 0.05 : 0.03;
    const effectiveDd = maxDrawdown > 0 ? maxDrawdown : Math.round(startingBalance * ddPct);
    const initialFloor = startingBalance - effectiveDd;
    const mllAfter = isElite ? initialFloor : startingBalance;
    const splitPct = purchaseSplitPct ?? 80;

    return {
      firmId: "myfundedperps",
      firmName: "MyFundedPerps",
      planId: isElite ? "elite" : "select",
      planName: isElite ? "Elite" : "Select",
      sizeLabel,
      startingBalance,
      initialMaxDrawdown: effectiveDd,
      initialMllFloor: floorAlreadyLocked && !isElite ? startingBalance : initialFloor,
      mllAfterPayout: mllAfter,
      mllAfterPayoutNote: isElite
        ? `Elite floor stays static at $${initialFloor.toLocaleString("en-US")} (no withdrawal lock).`
        : `1st withdrawal permanently locks MLL at $${startingBalance.toLocaleString("en-US")}.`,
      mllLocksOnPayout: !isElite && !floorAlreadyLocked,
      traderSplitPct: splitPct,
      liveFundSplitPct: 0,
      liveFundCapUsd: null,
      firmSplitPct: 100 - splitPct,
      splitSourceNote: `${splitPct}/${100 - splitPct} split (80/20 standard, 90/10 upgrade).`,
      bufferAboveStart: 0,
      keepBufferOnWithdrawal: false,
      minPayoutGross: 50,
      minPayoutNote: "$50 gross cash minimum ($0.01 store credit).",
      maxPayoutGross: null,
      maxPayoutPctOfProfit: null,
      minProfitGoal: 0,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      consistencyPct: null,
      consistencyExactIsOver: false,
      minCalendarDaysBetween: isElite ? 0 : 1,
      payoutWindowLabel: isElite ? "On demand (no daily limit)" : "1 request per NY calendar day (midnight ET)",
      processingLabel: "No published SLA (unverified)",
      processingStatus: "unverified",
      requiresFlatAccount: true,
      requiresFlatStatus: "verified",
      maxSimPayouts: null,
      lifetimeCapUsd: isElite ? null : 100000,
      sourceUrl: "https://docs.myfundedperpetuals.com/guides/challenges-and-rules",
      checkedDate: "2026-12-22",
      unverifiedNotes: [
        "Processing time SLA is not published in official docs (unverified, never blocks).",
        "Store credit bonus % conflicts across older sources (5% vs 10%) — unverified.",
      ],
      denialOptions: [
        {
          id: "mfp-not-flat",
          label: "Open position or resting order",
          reason: "Account must be completely flat before payout approval.",
        },
        {
          id: "mfp-news-window",
          label: "High-impact news window violation",
          reason: "Fill inside restricted high-impact news window (≥$50 profit flagged for review).",
        },
      ],
    };
  },
};
