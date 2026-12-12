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
  // Never compare prices across different instruments (e.g. MNQ position vs MES plan)
  const sameSymbolPlan = plan && plan.recommendedSymbol === position.symbol ? plan : null;
  const isLong = position.side === "buy";
  const actualStop = position.stopLoss;
  const recommendedStop = sameSymbolPlan ? sameSymbolPlan.stopLoss : null;

  const directionMatchesPlan = plan
    ? (isLong && plan.direction === "bullish") || (!isLong && plan.direction === "bearish")
    : null;

  let stopStatus: LiveTradeCoaching["stopStatus"] = "good";
  let stopNote = "Stop loss set.";
  if (actualStop === null) {
    stopStatus = "missing";
    stopNote = recommendedStop !== null
      ? `No stop set — place beyond wick @ ${recommendedStop.toFixed(2)}.`
      : plan && !sameSymbolPlan
        ? `No stop set (model plan is on ${plan.recommendedSymbol}; protect beyond ${position.symbol} wick).`
        : "No stop loss set — protect beyond the nearby diverging wick.";
  } else if (recommendedStop !== null && sameSymbolPlan && directionMatchesPlan) {
    const insideWick = isLong ? actualStop > recommendedStop : actualStop < recommendedStop;
    const actualRisk = Math.abs(position.entryPrice - actualStop);
    const modelRisk = Math.max(0.25, Math.abs(sameSymbolPlan.entryPrice - recommendedStop));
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
    const target = position.takeProfit ?? sameSymbolPlan?.targetPrice ?? null;
    if (target !== null) {
      const reward = isLong ? target - position.entryPrice : position.entryPrice - target;
      plannedRR = Number((reward / risk).toFixed(1));
    }
  }

  const liveR =
    risk > 0
      ? Number(((isLong ? currentPrice - position.entryPrice : position.entryPrice - currentPrice) / risk).toFixed(2))
      : null;

  const partials = (sameSymbolPlan?.partials ?? []).map((p) => ({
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

/** Short mentor review card when a simulated trade closes (supports multi-leg partial exits). */
export function evaluateClosedTradeReview(
  trade: SimTrade,
  checklist: NyOpenChecklistState | null,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
  siblingLegs?: readonly SimTrade[],
): ClosedTradeReview {
  const plan = checklist?.tradePlan ?? null;
  const isLong = trade.side === "buy";

  // Gather all closed legs belonging to the same position (partial exits share orderId)
  const legs =
    siblingLegs && siblingLegs.length > 0
      ? siblingLegs.filter((t) => t.orderId === trade.orderId && t.symbol === trade.symbol)
      : [trade];
  const effectiveLegs = legs.length > 0 ? legs : [trade];
  const totalQty = effectiveLegs.reduce((sum, l) => sum + Math.max(1, l.quantity), 0);
  const weightedExitPrice =
    effectiveLegs.reduce(
      (sum, l) => sum + (l.exitPrice ?? l.entryPrice) * Math.max(1, l.quantity),
      0,
    ) / Math.max(1, totalQty);
  const farthestExitPrice = isLong
    ? Math.max(...effectiveLegs.map((l) => l.exitPrice ?? l.entryPrice))
    : Math.min(...effectiveLegs.map((l) => l.exitPrice ?? l.entryPrice));
  const hasPartialExits = effectiveLegs.length > 1;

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

  const sameSymbolPlan = plan && plan.recommendedSymbol === trade.symbol ? plan : null;

  // 2. Stop placement
  let stopScore = 1;
  let stopVerdict = "No stop loss recorded on the trade.";
  if (trade.stopLoss !== null) {
    if (sameSymbolPlan) {
      const insideWick = isLong ? trade.stopLoss > sameSymbolPlan.stopLoss : trade.stopLoss < sameSymbolPlan.stopLoss;
      stopScore = insideWick ? 1 : 2;
      stopVerdict = insideWick
        ? `Stop @ ${trade.stopLoss.toFixed(2)} sat inside the wick stop (${sameSymbolPlan.stopLoss.toFixed(2)}).`
        : `Stop @ ${trade.stopLoss.toFixed(2)} properly protected beyond the diverging wick.`;
    } else {
      stopScore = 2;
      stopVerdict = `Stop loss defined @ ${trade.stopLoss.toFixed(2)}.`;
    }
  } else {
    stopScore = 0;
  }

  // 3. R:R achieved (blended across partial exits when multiple legs closed)
  const riskRef =
    trade.stopLoss !== null
      ? Math.abs(trade.entryPrice - trade.stopLoss)
      : sameSymbolPlan
        ? Math.abs(sameSymbolPlan.entryPrice - sameSymbolPlan.stopLoss)
        : 0;
  const pnlPoints = isLong ? weightedExitPrice - trade.entryPrice : trade.entryPrice - weightedExitPrice;
  const rrAchieved = riskRef > 0 ? Number((pnlPoints / riskRef).toFixed(2)) : null;

  // 4. Partials taken vs suggested
  const suggestedCount = sameSymbolPlan?.partials.length ?? 0;
  const reachedPartials = (sameSymbolPlan?.partials ?? []).filter((p) =>
    isLong ? farthestExitPrice >= p.price : farthestExitPrice <= p.price,
  );
  const partialsVerdict =
    !sameSymbolPlan && plan
      ? hasPartialExits
        ? `Scaled out across ${effectiveLegs.length} exits (avg ${weightedExitPrice.toFixed(2)}); model partials tracked on ${plan.recommendedSymbol}.`
        : `Partials tracked on ${plan.recommendedSymbol} (non-sweeping model side).`
      : suggestedCount === 0
        ? hasPartialExits
          ? `Scaled out across ${effectiveLegs.length} exits (blended avg ${weightedExitPrice.toFixed(2)}).`
          : "No nearby PD-array partials queued on this move."
        : reachedPartials.length > 0
          ? hasPartialExits
            ? `Scaled across ${effectiveLegs.length} exits and cleared ${reachedPartials.length}/${suggestedCount} suggested partials (${reachedPartials[reachedPartials.length - 1].label}).`
            : `Exit cleared ${reachedPartials.length}/${suggestedCount} suggested PD-array partials (${reachedPartials[reachedPartials.length - 1].label}).`
          : hasPartialExits
            ? `Scaled across ${effectiveLegs.length} exits before first suggested partial (${sameSymbolPlan!.partials[0].label} @ ${sameSymbolPlan!.partials[0].price.toFixed(2)}).`
            : `Exited before first suggested partial (${sameSymbolPlan!.partials[0].label} @ ${sameSymbolPlan!.partials[0].price.toFixed(2)}).`;

  // 5. Overall plan adherence
  const totalScore = entryScore + stopScore;
  const planFollowed: ClosedTradeReview["planFollowed"] =
    totalScore >= 4 ? "Followed" : totalScore >= 2 ? "Partial" : "Off-Plan";

  const rrStr = rrAchieved !== null ? `${rrAchieved >= 0 ? "+" : ""}${rrAchieved.toFixed(2)}R` : "N/A";
  const summary =
    planFollowed === "Followed"
      ? `Plan followed (${rrStr}${hasPartialExits ? ` blended across ${effectiveLegs.length} exits` : ""}). ${rrAchieved !== null && rrAchieved >= config.nyOpen.minRiskReward ? "Hit ≥5R target." : "Clean execution discipline."}`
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
