/* ------------------------------------------------------------------ */
/*  Tier 3 Step E: Light Trade Management Coaching & Post-Trade Review */
/*  Pure functions — zero mutations to storage.ts / drive.ts / store.  */
/* ------------------------------------------------------------------ */

import type { SimPosition, SimTrade } from "@/lib/backtesting/engine/order-engine";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type ConceptEngineConfig } from "./config";
import type { NyOpenChecklistState, SuggestedPartial } from "./ny-open-checklist";

export interface LiveTradeCoaching {
  positionId: string;
  symbol: string;
  side: "buy" | "sell";
  entryPrice: number;
  currentPrice: number;
  actualStop: number | null;
  recommendedStop: number | null;
  stopStatus: "good" | "missing" | "too_tight" | "wide";
  stopNote: string;
  plannedRR: number | null;
  liveR: number | null;
  partials: Array<SuggestedPartial & { reached: boolean }>;
  directionMatchesPlan: boolean | null;
}

export interface ClosedTradeReview {
  tradeId: string;
  symbol: string;
  side: "buy" | "sell";
  entryVerdict: string;
  stopVerdict: string;
  partialsVerdict: string;
  rrAchieved: number | null;
  planFollowed: "Followed" | "Partial" | "Off-Plan";
  summary: string;
}

/** Live coaching for an open simulated position against the active NY 9:30 plan. */
export function evaluateLiveTradeCoaching(
  position: SimPosition,
  currentPrice: number,
  checklist: NyOpenChecklistState | null,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): LiveTradeCoaching {
  const plan = checklist?.tradePlan ?? null;
  const isLong = position.side === "buy";
  const actualStop = position.stopLoss;
  const recommendedStop = plan ? plan.stopLoss : null;

  const directionMatchesPlan = plan
    ? (isLong && plan.direction === "bullish") || (!isLong && plan.direction === "bearish")
    : null;

  let stopStatus: LiveTradeCoaching["stopStatus"] = "good";
  let stopNote = "Stop loss set.";
  if (actualStop === null) {
    stopStatus = "missing";
    stopNote = recommendedStop
      ? `No stop set — place beyond wick @ ${recommendedStop.toFixed(2)}.`
      : "No stop loss set — protect beyond the nearby diverging wick.";
  } else if (recommendedStop !== null && directionMatchesPlan) {
    const insideWick = isLong ? actualStop > recommendedStop : actualStop < recommendedStop;
    const actualRisk = Math.abs(position.entryPrice - actualStop);
    const modelRisk = Math.max(0.25, Math.abs(plan!.entryPrice - recommendedStop));
    if (insideWick) {
      stopStatus = "too_tight";
      stopNote = `Stop (${actualStop.toFixed(2)}) sits inside the model wick stop (${recommendedStop.toFixed(2)}).`;
    } else if (actualRisk > modelRisk * 1.8) {
      stopStatus = "wide";
      stopNote = `Stop (${actualStop.toFixed(2)}) is wider than the wick stop (${recommendedStop.toFixed(2)}), compressing R:R.`;
    } else {
      stopStatus = "good";
      stopNote = `Protected beyond wick @ ${actualStop.toFixed(2)}.`;
    }
  }

  const effectiveStop = actualStop ?? recommendedStop;
  const risk = effectiveStop !== null ? Math.abs(position.entryPrice - effectiveStop) : 0;

  let plannedRR: number | null = null;
  if (risk > 0) {
    const target = position.takeProfit ?? plan?.targetPrice ?? null;
    if (target !== null) {
      const reward = isLong ? target - position.entryPrice : position.entryPrice - target;
      plannedRR = Number((reward / risk).toFixed(1));
    }
  }

  const liveR =
    risk > 0
      ? Number(((isLong ? currentPrice - position.entryPrice : position.entryPrice - currentPrice) / risk).toFixed(2))
      : null;

  const partials = (plan?.partials ?? []).map((p) => ({
    ...p,
    reached: isLong ? currentPrice >= p.price : currentPrice <= p.price,
  }));

  if (plannedRR !== null && plannedRR < config.nyOpen.minRiskReward && stopStatus === "good") {
    stopNote = `Planned R:R is ${plannedRR.toFixed(1)}R (model minimum ${config.nyOpen.minRiskReward}R).`;
  }

  return {
    positionId: position.orderId,
    symbol: position.symbol,
    side: position.side,
    entryPrice: position.entryPrice,
    currentPrice,
    actualStop,
    recommendedStop,
    stopStatus,
    stopNote,
    plannedRR,
    liveR,
    partials,
    directionMatchesPlan,
  };
}

/** Short mentor review card when a simulated trade closes. */
export function evaluateClosedTradeReview(
  trade: SimTrade,
  checklist: NyOpenChecklistState | null,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): ClosedTradeReview {
  const plan = checklist?.tradePlan ?? null;
  const isLong = trade.side === "buy";
  const exitPrice = trade.exitPrice ?? trade.entryPrice;

  // 1. Entry vs recommended zone
  let entryScore = 1;
  let entryVerdict = "Entered without an active NY 9:30 setup on the checklist.";
  if (plan) {
    const dirOk = (isLong && plan.direction === "bullish") || (!isLong && plan.direction === "bearish");
    const symOk = trade.symbol === plan.recommendedSymbol;
    const inLimit =
      plan.limitZone !== null &&
      trade.entryPrice >= plan.limitZone.low &&
      trade.entryPrice <= plan.limitZone.high;
    if (dirOk && symOk) {
      entryScore = 2;
      entryVerdict = inLimit
        ? `Aligned on ${plan.recommendedSymbol} inside ${plan.limitZone!.label} limit zone.`
        : `Aligned with ${plan.direction} model on ${plan.recommendedSymbol} (non-sweeping side).`;
    } else if (dirOk) {
      entryScore = 1;
      entryVerdict = `Direction matched (${plan.direction}), but ${plan.recommendedSymbol} was the non-sweeping sentiment side.`;
    } else {
      entryScore = 0;
      entryVerdict = `Counter to the ${plan.direction} NY 9:30 model.`;
    }
  } else if (checklist?.overallStatus === "no_valid_setup") {
    entryScore = 0;
    entryVerdict = `Entered during a "No valid setup" session (${checklist.noSetupReason ?? "criteria unmet"}).`;
  }

  // 2. Stop placement
  let stopScore = 1;
  let stopVerdict = "No stop loss recorded on the trade.";
  if (trade.stopLoss !== null) {
    if (plan) {
      const insideWick = isLong ? trade.stopLoss > plan.stopLoss : trade.stopLoss < plan.stopLoss;
      stopScore = insideWick ? 1 : 2;
      stopVerdict = insideWick
        ? `Stop @ ${trade.stopLoss.toFixed(2)} sat inside the wick stop (${plan.stopLoss.toFixed(2)}).`
        : `Stop @ ${trade.stopLoss.toFixed(2)} properly protected beyond the diverging wick.`;
    } else {
      stopScore = 2;
      stopVerdict = `Stop loss defined @ ${trade.stopLoss.toFixed(2)}.`;
    }
  } else {
    stopScore = 0;
  }

  // 3. R:R achieved
  const riskRef =
    trade.stopLoss !== null
      ? Math.abs(trade.entryPrice - trade.stopLoss)
      : plan
        ? Math.abs(plan.entryPrice - plan.stopLoss)
        : 0;
  const pnlPoints = isLong ? exitPrice - trade.entryPrice : trade.entryPrice - exitPrice;
  const rrAchieved = riskRef > 0 ? Number((pnlPoints / riskRef).toFixed(2)) : null;

  // 4. Partials taken vs suggested
  const suggestedCount = plan?.partials.length ?? 0;
  const reachedPartials = (plan?.partials ?? []).filter((p) =>
    isLong ? exitPrice >= p.price : exitPrice <= p.price,
  );
  const partialsVerdict =
    suggestedCount === 0
      ? "No nearby PD-array partials queued on this move."
      : reachedPartials.length > 0
        ? `Exit cleared ${reachedPartials.length}/${suggestedCount} suggested PD-array partials (${reachedPartials[reachedPartials.length - 1].label}).`
        : `Exited before first suggested partial (${plan!.partials[0].label} @ ${plan!.partials[0].price.toFixed(2)}).`;

  // 5. Overall plan adherence
  const totalScore = entryScore + stopScore;
  const planFollowed: ClosedTradeReview["planFollowed"] =
    totalScore >= 4 ? "Followed" : totalScore >= 2 ? "Partial" : "Off-Plan";

  const rrStr = rrAchieved !== null ? `${rrAchieved >= 0 ? "+" : ""}${rrAchieved.toFixed(2)}R` : "N/A";
  const summary =
    planFollowed === "Followed"
      ? `Plan followed (${rrStr}). ${rrAchieved !== null && rrAchieved >= config.nyOpen.minRiskReward ? "Hit ≥5R target." : "Clean execution discipline."}`
      : planFollowed === "Partial"
        ? `Partially followed (${rrStr}) — tighten entry side or stop placement next rep.`
        : `Off-plan (${rrStr}) — wait for confirmed NY 9:30 criteria and protect with a wick stop.`;

  return {
    tradeId: trade.id,
    symbol: trade.symbol,
    side: trade.side,
    entryVerdict,
    stopVerdict,
    partialsVerdict,
    rrAchieved,
    planFollowed,
    summary,
  };
}
