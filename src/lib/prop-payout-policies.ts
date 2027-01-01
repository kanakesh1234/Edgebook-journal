/* ------------------------------------------------------------------ */
/*  Canonical prop-firm Funded stage & official Payout Policies        */
/*                                                                     */
/*  Provides exact official payout rules (buffer / safety net,         */
/*  qualifying days & min daily profit, payout consistency, min/max    */
/*  withdrawal thresholds, waiting cadence, profit splits, floor lock) */
/*  and evaluation -> funded preset promotion resolution.              */
/* ------------------------------------------------------------------ */

import {
  presetsForFirm,
  presetById,
  type PropPreset,
} from "./prop-presets";
import type { PropAccountRules, PropPayoutPolicy } from "./backtesting/types";

let livePayoutOverrides: Record<string, Partial<PropPayoutPolicy>> = {};

export function applyPayoutPolicyOverrides(
  overrides: Record<string, Partial<PropPayoutPolicy>> | null | undefined,
): void {
  livePayoutOverrides = overrides ? { ...overrides } : {};
}

export function getLivePayoutOverrides(): Record<string, Partial<PropPayoutPolicy>> {
  return livePayoutOverrides;
}

export interface PayoutPolicyInput {
  presetId?: string | null;
  firmId?: string | null;
  planName?: string | null;
  startingBalance: number;
  maxDrawdown?: number | null;
  lockLevelDelta?: number | null;
  payoutLocksFloor?: boolean;
  payoutsLowerDrawdownBalance?: boolean;
  minTradingDays?: number | null;
  minDayProfit?: number | null;
  consistencyLimitPct?: number | null;
  consistencyScope?: string | null;
  consistencyExactIsOver?: boolean;
}

function approxK(sb: number): number {
  return Math.round(sb / 1000);
}

/**
 * Official inactivity limit in calendar days (breaches account if no trade placed).
 * Returns null when no inactivity breach is published.
 */
export function resolveInactivityDays(
  firmId: string | null | undefined,
  accountKind?: "evaluation" | "funded" | null,
): number | null {
  const f = (firmId || "").toLowerCase();
  if (!f) return null;
  if (f === "myfundedfutures" || f === "tradeify-perps") return 7;
  if (f === "myfundedperps") return accountKind === "funded" ? 7 : 30;
  if (f === "e8-markets") return 60;
  if (f === "breakout") return 90;
  if (f === "vest-markets" || f === "rebelsfunding") return null;
  if (
    f === "topstep" ||
    f === "apex" ||
    f === "take-profit-trader" ||
    f === "tradeify" ||
    f === "lucid-trading" ||
    f === "alpha-futures" ||
    f === "fundednext" ||
    f === "ftmo" ||
    f === "the5ers" ||
    f === "fundingpips" ||
    f === "blue-guardian" ||
    f === "fxify" ||
    f === "brightfunded" ||
    f === "funded-trading-plus" ||
    f === "alpha-capital-group" ||
    f === "bulenox" ||
    f === "tradeday" ||
    f === "earn2trade" ||
    f === "elite-trader-funding" ||
    f === "top-one-futures" ||
    f === "city-traders-imperium" ||
    f === "hola-prime" ||
    f === "lark-funding" ||
    f === "blusky-trading" ||
    f === "hyrotrader"
  ) {
    return 30;
  }
  return null;
}

/**
 * Resolve exact official payout rules for a firm/plan/account size.
 * Every rule here reflects verified official firm help-center terms.
 */
export function resolveBasePayoutPolicy(input: PayoutPolicyInput): PropPayoutPolicy {
  const f = (input.firmId || "").toLowerCase();
  const pl = (input.planName || "").toLowerCase();
  const sb = input.startingBalance || 50000;
  const k = approxK(sb);
  const ml = input.maxDrawdown ?? 2000;
  const baseLockDelta = input.lockLevelDelta ?? 100;
  const baseLocksFloor = Boolean(input.payoutLocksFloor);
  const consPct =
    input.consistencyScope === "payout" && input.consistencyLimitPct && input.consistencyLimitPct > 0
      ? input.consistencyLimitPct
      : null;

  let policy: PropPayoutPolicy = {
    profitSplitPct: 80,
    bufferUsd: 0,
    keepBufferOnWithdrawal: false,
    minPayoutUsd: 100,
    maxPayoutUsd: null,
    maxPayoutPctOfProfit: null,
    minQualifyingDays: input.minTradingDays ?? 0,
    minDayProfitUsd: input.minDayProfit ?? 0,
    minCalendarDaysBetweenPayouts: 0,
    payoutConsistencyPct: consPct,
    payoutConsistencyExactIsOver: Boolean(input.consistencyExactIsOver),
    payoutLocksFloor: baseLocksFloor,
    lockLevelDeltaUsd: baseLockDelta,
    payoutsLowerDrawdownBalance: input.payoutsLowerDrawdownBalance ?? true,
    maxSimPayouts: null,
    inactivityDays: resolveInactivityDays(input.firmId),
  };

  if (f === "topstep") {
    if (pl.includes("consistency")) {
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 125,
        maxPayoutUsd: 6000,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 3,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: 40,
        payoutConsistencyExactIsOver: false,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 0,
        summary: "XFA Consistency: 3 traded days, <=40% consistency, up to 50% of balance (max $6,000), 90/10 split; MLL locks at $0 on 1st payout.",
      };
    } else {
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 125,
        maxPayoutUsd: 5000,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: 150,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 0,
        summary: "XFA Standard: 5 winning days of $150+, up to 50% of balance (max $5,000), 90/10 split; MLL locks at $0 on 1st payout.",
      };
    }
  } else if (f === "myfundedfutures") {
    if (pl.includes("signature")) {
      policy = {
        ...policy,
        profitSplitPct: 80,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: sb <= 5000 ? 100 : 250,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 0,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 0,
        summary: `Signature Sim Funded: 80/20 split, $${sb <= 5000 ? 100 : 250} min, no buffer or consistency, withdrawals available anytime.`,
      };
    } else if (pl.includes("builder")) {
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 250,
        maxPayoutUsd: 2000,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 2,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 2,
        payoutConsistencyPct: 50,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 100,
        maxSimPayouts: 5,
        summary: "Builder Sim Funded: 90/10 split, $250 min / $2,000 max per payout (up to 5 sim payouts), 50% consistency, 48h window.",
      };
    } else if (pl.includes("pro")) {
      const buf = ml + 100;
      policy = {
        ...policy,
        profitSplitPct: 80,
        bufferUsd: buf,
        keepBufferOnWithdrawal: true,
        minPayoutUsd: 1000,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 0,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 14,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        summary: `Pro Sim Funded: 80/20 split, $${buf.toLocaleString()} required buffer kept above start, $1,000 min payout, 14-day cycle; MLL locks at +$100 after 1st payout.`,
      };
    } else {
      // Rapid / Rapid EOD
      const buf = ml + 100;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: buf,
        keepBufferOnWithdrawal: true,
        minPayoutUsd: 500,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 1,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 1,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        summary: `Rapid Sim Funded: 90/10 split, $${buf.toLocaleString()} buffer required (withdraw profits above buffer), $500 min payout, 24h cadence.`,
      };
    }
  } else if (f === "lucid-trading") {
    if (pl.includes("flex")) {
      const minDay = k <= 25 ? 100 : k <= 50 ? 150 : k <= 100 ? 200 : 250;
      const maxCap = k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 3000 : 4000;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 500,
        maxPayoutUsd: maxCap,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: minDay,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        summary: `LucidFlex Funded: 90/10 split, no buffer, 5 winning days of $${minDay}+, up to 50% of profit (max $${maxCap.toLocaleString()}), $500 min.`,
      };
    } else if (pl.includes("direct")) {
      const buf = ml + 100;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: buf,
        keepBufferOnWithdrawal: true,
        minPayoutUsd: 500,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: 20,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 100,
        summary: `LucidDirect: 90/10 split, $${buf.toLocaleString()} buffer, 20% consistency, $500 min payout.`,
      };
    } else {
      // LucidPro / LucidDaily
      const buf = ml + 100;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: buf,
        keepBufferOnWithdrawal: true,
        minPayoutUsd: 500,
        maxPayoutUsd: k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 3000 : 4000,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: pl.includes("pro") ? 5 : 1,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: pl.includes("pro") ? 40 : null,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 100,
        summary: `Lucid Funded: 90/10 split, $${buf.toLocaleString()} buffer kept above start, $500 min payout.`,
      };
    }
  } else if (f === "alpha-futures") {
    if (pl.includes("zero")) {
      const maxCap = k <= 25 ? 1000 : k <= 50 ? 1500 : 2500;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 200,
        maxPayoutUsd: maxCap,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: 200,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: 40,
        payoutConsistencyExactIsOver: true,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 0,
        summary: `Zero Qualified: 90/10 split, 5 winning days of $200+, 40% consistency, up to 50% of profits ($200 min / $${maxCap.toLocaleString()} max).`,
      };
    } else if (pl.includes("direct")) {
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 200,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: 200,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: 20,
        payoutConsistencyExactIsOver: true,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 0,
      };
    } else {
      // Standard / Advanced Qualified
      const maxCap = k <= 50 ? 3000 : k <= 100 ? 4000 : 5000;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 500,
        maxPayoutUsd: maxCap,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: 200,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: consPct ?? (pl.includes("standard") ? 40 : null),
        payoutConsistencyExactIsOver: true,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 0,
        summary: `Alpha Qualified: 90/10 split, 5 winning days of $200+, withdraw up to 50% of profit ($500 min / $${maxCap.toLocaleString()} max). No $0 MLL slide.`,
      };
    }
  } else if (f === "tradeify") {
    if (pl.includes("lightning")) {
      const buf = ml + 100;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: buf,
        keepBufferOnWithdrawal: true,
        minPayoutUsd: 500,
        maxPayoutUsd: k <= 25 ? 1000 : k <= 50 ? 2000 : k <= 100 ? 3000 : 3500,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 0,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: 20,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        summary: "Lightning Funded: 90/10 split, 20% initial payout consistency, locks MLL at +$100.",
      };
    } else if (pl.includes("daily")) {
      const buf = ml + 100;
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: buf,
        keepBufferOnWithdrawal: true,
        minPayoutUsd: 250,
        maxPayoutUsd: k <= 50 ? 2500 : k <= 100 ? 3000 : 4000,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: k <= 50 ? 150 : 250,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        summary: `Select Daily: 90/10 split, $${buf.toLocaleString()} buffer, $250 min payout, MLL locks at +$100 on 1st payout.`,
      };
    } else {
      // Select Flex / Growth
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 250,
        maxPayoutUsd: k <= 50 ? 2000 : k <= 100 ? 3000 : 5000,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: k <= 50 ? 150 : 250,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        summary: "Select Flex: 90/10 split, no buffer, 5 winning days per cycle, up to 50% of profits ($250 min); 1st payout locks MLL at +$100.",
      };
    }
  } else if (f === "take-profit-trader") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: ml,
      keepBufferOnWithdrawal: true,
      minPayoutUsd: 1,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      payoutLocksFloor: true,
      lockLevelDeltaUsd: 0,
      summary: `TPT PRO: 80/20 split, clear $${ml.toLocaleString()} buffer above start and withdraw excess profits from day 1; floor locks at $0.`,
    };
  } else if (f === "apex") {
    const buf = ml + 100;
    const minDay = k <= 25 ? 150 : k <= 50 ? 200 : k <= 100 ? 250 : 300;
    policy = {
      ...policy,
      profitSplitPct: 100,
      bufferUsd: buf,
      keepBufferOnWithdrawal: true,
      minPayoutUsd: 500,
      maxPayoutUsd: k <= 25 ? 1500 : k <= 50 ? 2000 : k <= 100 ? 2500 : 3000,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 5,
      minDayProfitUsd: minDay,
      minCalendarDaysBetweenPayouts: 7,
      payoutConsistencyPct: 50,
      payoutLocksFloor: true,
      lockLevelDeltaUsd: 100,
      maxSimPayouts: 6,
      summary: `Apex PA: 100% split, $${buf.toLocaleString()} safety net, 5 qualifying days ($${minDay}+), <=50% consistency, $500 min payout, up to 6 payouts.`,
    };
  } else if (f === "fundednext") {
    if (pl.includes("flex") || (!pl.includes("stellar") && !pl.includes("rapid") && !pl.includes("direct"))) {
      const maxCap = k <= 50 ? 2500 : k <= 100 ? 4000 : 5000;
      policy = {
        ...policy,
        profitSplitPct: 95,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 250,
        maxPayoutUsd: maxCap,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 5,
        minDayProfitUsd: k <= 100 ? 200 : 250,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
        maxSimPayouts: 5,
        summary: `FundedNext Flex: 95% reward share, no buffer or consistency, 5 Benchmark Days ($${k <= 100 ? 200 : 250}+) & $250 min (up to 50% / $${maxCap.toLocaleString()}).`,
      };
    } else if (pl.includes("stellar")) {
      policy = {
        ...policy,
        profitSplitPct: 80,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: Math.max(50, Math.round(sb * 0.01)),
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 0,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: pl.includes("instant") ? 0 : 14,
        payoutConsistencyPct: null,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 0,
      };
    } else {
      // Rapid Pro / Rapid Daily / Direct Futures
      policy = {
        ...policy,
        profitSplitPct: 90,
        bufferUsd: pl.includes("daily") ? ml + 100 : 0,
        keepBufferOnWithdrawal: pl.includes("daily"),
        minPayoutUsd: 250,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: 50,
        minQualifyingDays: 0,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 100,
      };
    }
  } else if (f === "tradeday") {
    if (pl.includes("fast pass")) {
      policy = {
        ...policy,
        profitSplitPct: 80,
        tieredSplitThresholdUsd: 4000,
        tieredSplitBelowPct: 50,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 250,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 5,
        minDayProfitUsd: k <= 25 ? 100 : k <= 50 ? 150 : k <= 100 ? 200 : 250,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: 45,
        payoutLocksFloor: true,
        lockLevelDeltaUsd: 0,
        summary: "TradeDay Fast Pass: 50% split up to $4K profit then 80%, 5 winning days, <=45% consistency, $250 min.",
      };
    } else {
      policy = {
        ...policy,
        profitSplitPct: 80,
        tieredSplitThresholdUsd: 4000,
        tieredSplitBelowPct: 50,
        bufferUsd: 0,
        keepBufferOnWithdrawal: false,
        minPayoutUsd: 250,
        maxPayoutUsd: null,
        maxPayoutPctOfProfit: null,
        minQualifyingDays: 1,
        minDayProfitUsd: 0,
        minCalendarDaysBetweenPayouts: 0,
        payoutConsistencyPct: null,
        payoutLocksFloor: false,
        lockLevelDeltaUsd: 0,
        payoutsLowerDrawdownBalance: false,
        summary: "TradeDay Quick Pay Sim: 50% split <$4,000 then 80%, no buffer, no consistency, 1 day min, $250 min withdrawal.",
      };
    }
  } else if (f === "bulenox") {
    const buf = ml + 100;
    policy = {
      ...policy,
      profitSplitPct: 90,
      first100SplitCapUsd: 10000,
      bufferUsd: buf,
      keepBufferOnWithdrawal: true,
      minPayoutUsd: 1000,
      maxPayoutUsd: k <= 25 ? 1000 : k <= 50 ? 1500 : 2500,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 10,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 7,
      payoutConsistencyPct: 40,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 100,
      summary: `Bulenox Master: 100% of first $10K then 90/10, $${buf.toLocaleString()} safety reserve kept in account, 10 trading days, 40% consistency, $1,000 min.`,
    };
  } else if (f === "earn2trade") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 7,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: "Earn2Trade LiveSim: 80/20 split, no buffer required, $100 min weekly withdrawal.",
    };
  } else if (f === "elite-trader-funding") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      first100SplitCapUsd: 12500,
      bufferUsd: ml + 100,
      keepBufferOnWithdrawal: true,
      minPayoutUsd: 250,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: input.minTradingDays ?? 8,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: consPct,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 100,
      summary: "ETF Sim-Funded: 100% up to $12.5K then 80/20, 8+ active days per cycle, $250 min withdrawal.",
    };
  } else if (f === "top-one-futures") {
    const buf = pl.includes("ignite") ? 0 : ml;
    policy = {
      ...policy,
      profitSplitPct: 90,
      bufferUsd: buf,
      keepBufferOnWithdrawal: buf > 0,
      minPayoutUsd: pl.includes("ignite") ? 250 : 500,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: 50,
      minQualifyingDays: input.minTradingDays ?? (pl.includes("access") ? 5 : 0),
      minDayProfitUsd: input.minDayProfit ?? 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: consPct,
      payoutLocksFloor: true,
      lockLevelDeltaUsd: 100,
    };
  } else if (f === "ftmo") {
    policy = {
      ...policy,
      profitSplitPct: pl.includes("1-step") ? 90 : 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 20,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: input.minTradingDays ?? 0,
      minDayProfitUsd: input.minDayProfit ?? 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: `FTMO Funded: ${pl.includes("1-step") ? "90/10" : "80/20"} split, $20 min withdrawal, 14-day first payout window.`,
    };
  } else if (f === "the5ers") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 150,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: "The5ers Funded: 80/20 split, $150 min withdrawal, 14-day bi-weekly payout cycle.",
    };
  } else if (f === "blue-guardian") {
    policy = {
      ...policy,
      profitSplitPct: 85,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: input.minTradingDays ?? 0,
      minDayProfitUsd: input.minDayProfit ?? 0,
      minCalendarDaysBetweenPayouts: pl.includes("instant") ? 0 : 14,
      payoutConsistencyPct: consPct,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };
  } else if (f === "fxify") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 50,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: input.minTradingDays ?? 1,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: consPct,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };
  } else if (f === "brightfunded") {
    const isInstant = pl.includes("instant");
    policy = {
      ...policy,
      profitSplitPct: isInstant ? 90 : 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: isInstant ? 15 : null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: isInstant
        ? "BrightFunded Instant: 90/10 split, 15% payout consistency rule, $100 min withdrawal, 14-day cycle."
        : "BrightFunded Funded: 80/20 split, $100 min withdrawal, 14-day payout cycle.",
    };
  } else if (f === "fundingpips") {
    const isLabs = pl.includes("labs");
    policy = {
      ...policy,
      profitSplitPct: isLabs ? 85 : 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: Math.max(50, Math.round(sb * 0.01)),
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: isLabs ? 1 : 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: isLabs
        ? "FundingPips 1-Step Labs 001: 85/15 split, daily payout cycle, 1% min withdrawal."
        : "FundingPips Funded: 80/20 split, 1% min withdrawal ($50 floor), 14-day cycle.",
    };
  } else if (f === "e8-markets") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: Math.max(100, Math.round(sb * 0.01)),
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: input.minTradingDays ?? 1,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: consPct,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };
  } else if (f === "funded-trading-plus") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 50,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 7,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };
  } else if (f === "alpha-capital-group") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };
  } else if (f === "vest-markets") {
    policy = {
      ...policy,
      profitSplitPct: pl.includes("instant") ? 95 : 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 0,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: pl.includes("instant")
        ? "Vest Instant: 95% split, no minimum payout, no cap, static floor unchanged on claim (24h credit + 24h withdrawal)."
        : "Vest 1-Step: split chosen at purchase (70/80/90/95%, default 80%), no minimum payout, no cap, static floor unchanged.",
    };
  } else if (f === "myfundedperps") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 50,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };
  } else if (f === "tradeify-perps") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: sb <= 10000 ? 100 : 200,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    };

  } else if (f === "city-traders-imperium") {
    const isDirect = pl.includes("direct");
    policy = {
      ...policy,
      profitSplitPct: isDirect ? 70 : 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: isDirect
        ? "CTI Direct Funding: 70% base split (scales to 100% VIP), $100 min, 14-day cycle, no payout consistency."
        : "CTI Funded: 80% base split (scales to 100% VIP), $100 min, 1st payout in 7d then 14-day cycle, no payout consistency.",
    };
  } else if (f === "hola-prime") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 3,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: "Hola Prime Funded: 80% base split (up to 95%), 3 profitable days, $100 min, 14-day bi-weekly cycle (1-hour audited payouts), no consistency.",
    };
  } else if (f === "breakout") {
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 50,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: "Breakout Funded (Kraken): 80% split (90% add-on), $50 min net, 24/7 on-demand USDC payouts, no cap or consistency.",
    };
  } else if (f === "blusky-trading") {
    const maxCap = k <= 25 ? 1500 : k <= 50 ? 2500 : k <= 100 ? 3000 : k <= 150 ? 1500 : k <= 200 ? 2500 : 3000;
    policy = {
      ...policy,
      profitSplitPct: 90,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 250,
      maxPayoutUsd: maxCap,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: input.minTradingDays ?? 0,
      minDayProfitUsd: input.minDayProfit ?? 0,
      minCalendarDaysBetweenPayouts: 1,
      payoutConsistencyPct: consPct,
      payoutLocksFloor: true,
      lockLevelDeltaUsd: 100,
      summary: `BluSky Funded: 90/10 split, $250 min, daily Mon-Fri payouts (7-day cap $${maxCap.toLocaleString()}), floor locks at +$100.`,
    };
  } else if (f === "rebelsfunding") {
    const split = pl.includes("bronze") ? 80 : 75;
    policy = {
      ...policy,
      profitSplitPct: split,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 50,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: `RebelsFunding Funded: ${split}% base split (scales to 90%), $50 min, 14-day cycle, no payout consistency.`,
    };
  } else if (f === "lark-funding") {
    const isInstant = pl.includes("instant");
    policy = {
      ...policy,
      profitSplitPct: isInstant ? 90 : 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 100,
      maxPayoutUsd: null,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: isInstant ? 0 : 14,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: isInstant
        ? "Lark Instant Funded: 90/10 split, $100 min, on-demand 1st payout (then 30-day cycle), no consistency."
        : "Lark Funded: 80/20 split, $100 min, 14-day payout cycle, no consistency.",
    };
  } else if (f === "hyrotrader") {
    const isInstant = pl.includes("instant");
    const maxCap = Math.round(sb * 0.05);
    policy = {
      ...policy,
      profitSplitPct: 80,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minPayoutUsd: 25,
      maxPayoutUsd: maxCap,
      maxPayoutPctOfProfit: null,
      minQualifyingDays: isInstant ? 3 : 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
      summary: `HyroTrader Funded: 80% base split (scales to 90%), $25 min net, max 5% ($${maxCap.toLocaleString()}) per request${isInstant ? ", 3 min trading days" : ""}, no funded consistency.`,
    };
  }

  // Apply any live-synced override from official websites if present
  const keysToTry = [
    input.presetId || "",
    `${f}:${normalizePlanFamily(input.planName)}`,
    f,
  ].filter(Boolean);
  for (const key of keysToTry) {
    const ov = livePayoutOverrides[key];
    if (ov) {
      policy = { ...policy, ...ov };
    }
  }

  return policy;
}

export function normalizePlanFamily(planName: string | null | undefined): string {
  return (planName || "")
    .toLowerCase()
    .replace(/\(\d+%\s+consistency(?:\s+add-on)?\)/gi, "")
    .replace(/\s+(?:phase\s*\d+|step\s*\d+|challenge|verification|evaluation|funded|eod|intraday|trailing|static|one day)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Find matching funded preset(s) in PROP_PRESETS for a passed evaluation preset/rules.
 * Handles multi-track firms (e.g. Topstep Combine -> [XFA, XFA Consistency],
 * Tradeify Select -> [Select Flex, Select Daily]) and direct 1-to-1 plans
 * (e.g. MFFU Rapid -> Rapid Funded, TPT Test -> PRO Funded, LucidFlex -> LucidFlex Funded).
 */
export function resolveFundedCandidates(
  evalRules: Pick<
    PropAccountRules,
    "presetId" | "firmId" | "planName" | "maxDrawdown" | "drawdownMode" | "trailingBasis"
  > | null | undefined,
  startingBalance: number,
): PropPreset[] {
  if (!evalRules?.firmId) return [];
  const fundedPresets = presetsForFirm(evalRules.firmId).filter(
    (p) => p.accountKind === "funded" && p.startingBalance === startingBalance,
  );
  if (fundedPresets.length === 0) return [];

  const firmId = evalRules.firmId.toLowerCase();
  const plan = (evalRules.planName || "").toLowerCase();
  const family = normalizePlanFamily(evalRules.planName);

  // Explicit multi-track or cross-name eval -> funded mappings
  if (firmId === "topstep" && (plan.includes("combine") || plan.includes("xfa"))) {
    const xfas = fundedPresets.filter((p) => p.planName.toLowerCase().includes("xfa"));
    if (xfas.length > 0) return xfas;
  }
  if (firmId === "take-profit-trader") {
    const pros = fundedPresets.filter((p) => p.planName.toLowerCase() === "pro");
    if (pros.length > 0) return pros;
  }
  if (firmId === "tradeify" && plan.includes("select")) {
    const selects = fundedPresets.filter((p) => p.planName.toLowerCase().includes("select"));
    if (selects.length > 0) return selects;
  }
  if (firmId === "myfundedfutures" && plan.includes("rapid eod")) {
    const exact = fundedPresets.filter((p) => p.planName.toLowerCase() === "rapid eod");
    if (exact.length > 0) return exact;
  }
  if (firmId === "myfundedfutures" && plan.includes("rapid") && !plan.includes("eod")) {
    const exact = fundedPresets.filter((p) => p.planName.toLowerCase() === "rapid");
    if (exact.length > 0) return exact;
  }
  if (firmId === "myfundedfutures" && plan.includes("pro")) {
    const exact = fundedPresets.filter((p) => p.planName.toLowerCase() === "pro");
    if (exact.length > 0) return exact;
  }

  // Exact plan name match first
  const exactPlan = fundedPresets.filter((p) => p.planName.toLowerCase() === plan);
  if (exactPlan.length > 0) return exactPlan;

  // Plan family match (e.g. "2-Step Challenge" -> "2-Step FTMO Account" / "Stellar 2-Step Funded")
  if (family) {
    const famMatches = fundedPresets.filter((p) => normalizePlanFamily(p.planName) === family);
    if (famMatches.length > 0) return famMatches;
    const prefixMatches = fundedPresets.filter(
      (p) =>
        normalizePlanFamily(p.planName).includes(family) ||
        family.includes(normalizePlanFamily(p.planName)),
    );
    if (prefixMatches.length > 0) return prefixMatches;
  }

  // Drawdown-mode / maxLoss fallback
  const ddMatches = fundedPresets.filter(
    (p) =>
      p.drawdownMode === evalRules.drawdownMode &&
      (evalRules.maxDrawdown <= 0 || Math.abs(p.maxLoss - evalRules.maxDrawdown) <= 500),
  );
  return ddMatches.length > 0 ? ddMatches : fundedPresets.slice(0, 1);
}

/**
 * Derive exact Funded-stage PropAccountRules & PropPayoutPolicy from an Evaluation config.
 */
export function buildFundedAccountRulesFromEval(
  evalRules: PropAccountRules,
  startingBalance: number,
  chosenFundedPresetId?: string | null,
): { rules: PropAccountRules; payoutPolicy: PropPayoutPolicy; fundedPreset: PropPreset | null } {
  const candidates = resolveFundedCandidates(evalRules, startingBalance);
  const explicit = chosenFundedPresetId ? presetById(chosenFundedPresetId) : undefined;
  const fundedPreset =
    (explicit && explicit.accountKind === "funded" ? explicit : null) ??
    candidates[0] ??
    null;

  if (fundedPreset) {
    const drawdownMode = fundedPreset.drawdownMode === "static" ? "static" : "trailing";
    const dailyLossLimit =
      fundedPreset.dailyLossLimit != null && fundedPreset.dailyLossLimit > 0
        ? fundedPreset.dailyLossLimit
        : fundedPreset.dailyLossPctOfDayStart != null && fundedPreset.dailyLossPctOfDayStart > 0
          ? Math.round((startingBalance * fundedPreset.dailyLossPctOfDayStart) / 100)
          : evalRules.dailyLossLimit ?? null;

    const payoutPolicy = resolveBasePayoutPolicy({
      presetId: fundedPreset.id,
      firmId: fundedPreset.firmId,
      planName: fundedPreset.planName,
      startingBalance: fundedPreset.startingBalance,
      maxDrawdown: fundedPreset.maxLoss,
      lockLevelDelta: fundedPreset.lockLevelDelta,
      payoutLocksFloor: fundedPreset.payoutLocksFloor,
      payoutsLowerDrawdownBalance: fundedPreset.payoutsLowerDrawdownBalance,
      minTradingDays: fundedPreset.minTradingDays,
      minDayProfit: fundedPreset.minDayProfit,
      consistencyLimitPct: fundedPreset.consistencyLimitPct,
      consistencyScope: fundedPreset.consistencyScope,
      consistencyExactIsOver: fundedPreset.consistencyExactIsOver,
    });

    const rules: PropAccountRules = {
      ...evalRules,
      presetId: fundedPreset.id,
      firmId: fundedPreset.firmId,
      firmName: fundedPreset.firmName,
      planName: fundedPreset.planName,
      sizeLabel: fundedPreset.sizeLabel,
      profitTarget: null,
      maxDrawdown: fundedPreset.maxLoss,
      drawdownMode,
      trailingBasis: drawdownMode === "trailing" ? (fundedPreset.trailingBasis ?? "eod") : null,
      lockLevelDelta: fundedPreset.lockLevelDelta ?? payoutPolicy.lockLevelDeltaUsd,
      payoutLocksFloor: fundedPreset.payoutLocksFloor ?? payoutPolicy.payoutLocksFloor,
      payoutsLowerDrawdownBalance:
        fundedPreset.payoutsLowerDrawdownBalance ?? payoutPolicy.payoutsLowerDrawdownBalance ?? true,
      dailyLossLimit,
      dailyLossMode: fundedPreset.dailyLossMode ?? evalRules.dailyLossMode,
      dailyLossPctOfDayStart: fundedPreset.dailyLossPctOfDayStart,
      maxContractsRaw: fundedPreset.maxContracts ?? evalRules.maxContractsRaw,
      minTradingDays: payoutPolicy.minQualifyingDays,
      minDayProfit: payoutPolicy.minDayProfitUsd,
      consistencyRule:
        payoutPolicy.payoutConsistencyPct != null && payoutPolicy.payoutConsistencyPct > 0
          ? { enabled: true, maxDailyProfitPct: payoutPolicy.payoutConsistencyPct }
          : undefined,
      consistencyScope: payoutPolicy.payoutConsistencyPct ? "payout" : null,
      consistencyBasis: payoutPolicy.payoutConsistencyPct ? "since_last_payout" : null,
      consistencyExactIsOver: payoutPolicy.payoutConsistencyExactIsOver,
      sessionClock: fundedPreset.sessionClock ?? evalRules.sessionClock,
      payoutPolicy,
    };

    return { rules, payoutPolicy, fundedPreset };
  }

  // Fallback when firm only lists an evaluation preset (e.g. Apex, Earn2Trade)
  const payoutPolicy = resolveBasePayoutPolicy({
    presetId: evalRules.presetId,
    firmId: evalRules.firmId,
    planName: evalRules.planName,
    startingBalance,
    maxDrawdown: evalRules.maxDrawdown,
    lockLevelDelta: evalRules.lockLevelDelta,
    payoutLocksFloor: evalRules.payoutLocksFloor,
    payoutsLowerDrawdownBalance: evalRules.payoutsLowerDrawdownBalance,
    minTradingDays: evalRules.minTradingDays,
    minDayProfit: evalRules.minDayProfit,
    consistencyLimitPct: evalRules.consistencyRule?.maxDailyProfitPct,
    consistencyScope: evalRules.consistencyScope,
    consistencyExactIsOver: evalRules.consistencyExactIsOver,
  });

  const rules: PropAccountRules = {
    ...evalRules,
    profitTarget: null,
    lockLevelDelta: evalRules.lockLevelDelta ?? payoutPolicy.lockLevelDeltaUsd,
    payoutLocksFloor: evalRules.payoutLocksFloor ?? payoutPolicy.payoutLocksFloor,
    payoutsLowerDrawdownBalance:
      evalRules.payoutsLowerDrawdownBalance ?? payoutPolicy.payoutsLowerDrawdownBalance ?? true,
    minTradingDays: payoutPolicy.minQualifyingDays,
    minDayProfit: payoutPolicy.minDayProfitUsd,
    consistencyRule:
      payoutPolicy.payoutConsistencyPct != null && payoutPolicy.payoutConsistencyPct > 0
        ? { enabled: true, maxDailyProfitPct: payoutPolicy.payoutConsistencyPct }
        : undefined,
    consistencyScope: payoutPolicy.payoutConsistencyPct ? "payout" : null,
    consistencyBasis: payoutPolicy.payoutConsistencyPct ? "since_last_payout" : null,
    consistencyExactIsOver: payoutPolicy.payoutConsistencyExactIsOver,
    payoutPolicy,
  };

  return { rules, payoutPolicy, fundedPreset: null };
}

/**
 * Compute trader split % for a given payout request accounting for tiered splits
 * (e.g. Bulenox first $10K @ 100%, TradeDay 50% below $4K then 80%).
 */
export function resolveEffectiveSplitPct(
  policy: PropPayoutPolicy,
  totalPaidGrossSoFar: number,
  currentNetProfitInFunded: number,
): number {
  if (
    policy.first100SplitCapUsd != null &&
    policy.first100SplitCapUsd > 0 &&
    totalPaidGrossSoFar < policy.first100SplitCapUsd
  ) {
    return 100;
  }
  if (
    policy.tieredSplitThresholdUsd != null &&
    policy.tieredSplitBelowPct != null &&
    currentNetProfitInFunded < policy.tieredSplitThresholdUsd
  ) {
    return policy.tieredSplitBelowPct;
  }
  return policy.profitSplitPct;
}
