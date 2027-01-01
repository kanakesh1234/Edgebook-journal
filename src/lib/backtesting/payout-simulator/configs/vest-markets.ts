import type { FirmPayoutConfigDef } from "../types";

export const VEST_MARKETS_CONFIG: FirmPayoutConfigDef = {
  firmId: "vest-markets",
  firmName: "Vest Markets",
  verified: true,
  checkedDate: "2026-12-22",
  sourceUrl: "https://www.vestmarkets.com/",
  steps: [
    { kind: "eligibility", label: "Account & Rules", subtitle: "Check your current claim eligibility." },
    { kind: "amount", label: "Claim Amount", subtitle: "Choose how much profit to claim from your Funded Account." },
    { kind: "method", label: "Crypto Wallet", subtitle: "Select currency & paste a simulated wallet address (Funded → Primary → USDC)." },
    { kind: "review", label: "Confirm Claim", subtitle: "Review your post-claim floor, room left, and 2-day settlement." },
    { kind: "status", label: "Processing", subtitle: "Exact 2-day flow: 24h Funded → Primary Account, then 24h Primary → USDC Wallet." },
  ],
  methods: [
    {
      id: "vest-primary-usdc",
      label: "Primary Account → Crypto Wallet (USDC)",
      description: "Funded Account profits credit to your Vest Primary Account in 24h, then settle to your USDC wallet in 24h (2 days total).",
      status: "verified",
      isCrypto: true,
      supportedCurrencies: [
        { id: "usdc-arb", label: "USDC", network: "Arbitrum", sampleAddress: "0xSIM71C9A2E4B80F1D3C5E7A9B1F2E4D6C8A04F2A" },
        { id: "usdc-base", label: "USDC", network: "Base", sampleAddress: "0xSIM94B2F7C1E3A5D80F2C4E6A8B0D2F4E6A81C9B" },
        { id: "usdc-eth", label: "USDC", network: "Ethereum (ERC-20)", sampleAddress: "0xSIM38E5D1A9C7B2F40E6A8C0D2F4B6E8A1C37D4E" },
        { id: "usdc-poly", label: "USDC", network: "Polygon", sampleAddress: "0xSIM62A8F4D0B2E6C81A3F5D7B9E1C3A5F7D92E8C" },
        { id: "usdc-sol", label: "USDC", network: "Solana", sampleAddress: "SIMSoL8kQ3mN7pR2vX9yZ4wB6cD1fG5hJ8kL2mPz9A" },
      ],
    },
  ],
  statuses: [
    {
      id: "funded-to-primary",
      label: "Processing: Funded → Primary Account",
      description: "Day 1 of 2 — Claim submitted from Funded Account. Reviewing static floor & crediting net USDC to your Vest Primary Account.",
      waitMs: 1000 * 60 * 60 * 24,
      waitLabel: "24 hours",
    },
    {
      id: "primary-to-wallet",
      label: "Processing: Primary Account → USDC Wallet",
      description: "Day 2 of 2 — Net USDC credited to Primary Account and settling to your simulated crypto wallet address.",
      waitMs: 1000 * 60 * 60 * 24,
      waitLabel: "24 hours",
    },
    {
      id: "paid",
      label: "Approved & Paid (USDC)",
      description: "2-day settlement complete. Simulated payout approved and delivered to your wallet.",
      waitMs: 0,
      waitLabel: "Approved",
    },
  ],
  resolveRules: ({ planName, sizeLabel, startingBalance, maxDrawdown, purchaseSplitPct }) => {
    const isInstant = planName.toLowerCase().includes("instant");
    const effectiveDd =
      isInstant && startingBalance === 500
        ? 10
        : maxDrawdown > 0
          ? maxDrawdown
          : isInstant
            ? Math.round(startingBalance * 0.04)
            : Math.round(startingBalance * 0.06);
    const floor = Math.max(0, startingBalance - effectiveDd);
    const splitPct = isInstant ? 95 : (purchaseSplitPct ?? 80);

    return {
      firmId: "vest-markets",
      firmName: "Vest Markets",
      planId: isInstant ? "instant" : "1-step",
      planName: isInstant ? "Instant" : "1-Step",
      sizeLabel,
      startingBalance,
      initialMaxDrawdown: effectiveDd,
      initialMllFloor: floor,
      mllAfterPayout: floor,
      mllAfterPayoutNote:
        isInstant && startingBalance === 500
          ? "Static $490 floor ($10 / 2% DD) stays unchanged."
          : `Static floor stays at $${floor.toLocaleString("en-US")}.`,
      mllLocksOnPayout: false,
      traderSplitPct: splitPct,
      liveFundSplitPct: 0,
      liveFundCapUsd: null,
      firmSplitPct: 100 - splitPct,
      splitSourceNote: isInstant
        ? "95% fixed split on Instant accounts."
        : purchaseSplitPct != null
          ? `${purchaseSplitPct}% split chosen at purchase.`
          : "Split is chosen at purchase (70 / 80 / 90 / 95%); using session default.",
      bufferAboveStart: 0,
      keepBufferOnWithdrawal: false,
      minPayoutGross: 0,
      minPayoutNote: "No minimum claim amount.",
      maxPayoutGross: null,
      maxPayoutPctOfProfit: null,
      minProfitGoal: 0,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      consistencyPct: null,
      consistencyExactIsOver: false,
      minCalendarDaysBetween: 0,
      payoutWindowLabel: "On demand — claim anytime",
      processingLabel: "24h credit to Primary + 24h USDC withdrawal",
      processingStatus: "verified",
      requiresFlatAccount: false,
      requiresFlatStatus: "unverified",
      maxSimPayouts: null,
      lifetimeCapUsd: null,
      sourceUrl: "https://www.vestmarkets.com/",
      checkedDate: "2026-12-22",
      unverifiedNotes: [
        "Flat account requirement before claiming is unverified and never blocks.",
        ...(!isInstant && purchaseSplitPct == null
          ? ["1-Step split is selected at purchase (70/80/90/95%) — session did not record a custom purchase split."]
          : []),
      ],
      denialOptions: [
        {
          id: "vest-dd-breach",
          label: "Equity touched static floor",
          reason: `Account equity dropped below the static floor ($${floor.toLocaleString("en-US")}).`,
        },
        {
          id: "vest-terms",
          label: "Terms violation during review",
          reason: "Prohibited trading conduct identified under Vest Capital terms.",
        },
      ],
    };
  },
};
