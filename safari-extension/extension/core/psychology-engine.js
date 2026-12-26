/* EdgeBook Silent Trade Capture — Pure Rule-Based Psychology Engine (Phase 5).
 * Input: completed trade record (+ optional threshold config).
 * Output: psychology object { verdict, disciplineScore, tooShort, factors, tags, reasons, evidence,
 *         chokedTrade, narrative, factualItems, thresholds }.
 * Pure, deterministic, unit-tested — no DOM or storage side effects.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookPsychologyEngine = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TAGS = Object.freeze({
    DISCIPLINED_TRAIL: "DISCIPLINED_TRAIL",
    FEAR_OF_LOSS: "FEAR_OF_LOSS",
    PREMATURE_BE: "PREMATURE_BE",
    LOSS_AVERSION: "LOSS_AVERSION",
    HOPE_AND_HOLD: "HOPE_AND_HOLD",
    BROKEN_RULE: "BROKEN_RULE",
    GOOD_PARTIAL: "GOOD_PARTIAL",
    NEUTRAL_PARTIAL: "NEUTRAL_PARTIAL",
    PROFIT_ANXIETY: "PROFIT_ANXIETY",
    CONFIDENCE_ADD: "CONFIDENCE_ADD",
    AVERAGING_DOWN_RISK: "AVERAGING_DOWN_RISK",
    PLAN_FOLLOWED: "PLAN_FOLLOWED",
    RISK_ACCEPTED: "RISK_ACCEPTED",
    NEUTRAL_MANUAL_EXIT: "NEUTRAL_MANUAL_EXIT",
    EARLY_EXIT: "EARLY_EXIT",
    EMOTIONAL_EXIT: "EMOTIONAL_EXIT",
  });

  const DEFAULT_CONFIG = Object.freeze({
    // Short-trade threshold: below this, refuse behavioral verdict & report factual items only
    shortTradeMinMs: 15_000,

    // Rule 1: SL moved to break-even or profit lock
    disciplinedTrailMinTpPct: 50,
    // No-TP fallback R-progress thresholds (configurable)
    disciplinedTrailMinR: 1.0,
    earlyBeMaxR: 0.5,

    // Rule 2: SL tightened (still risking) early in trade
    earlyTightenMaxTpPct: 40,
    earlyTightenMaxR: 0.5,
    chokedWickMaxStopDistRatio: 0.55,

    // Rule 4: Partials
    earlyPartialMaxTpPct: 25,
    plannedPartialMinR: 2.0,
    neutralPartialMinR: 1.0,

    // Rule 6: Nuanced manual exit thresholds
    neutralManualMinTpPct: 75,
    earlyExitMaxTpPct: 50,
    drawdownScareWindowMs: 60_000,

    // Discipline score weights (base 75, clamped 0..100; penalties capped per category so one trade isn't crushed)
    baseScore: 75,
    deltas: {
      DISCIPLINED_TRAIL: 10,
      FEAR_OF_LOSS: -12,
      PREMATURE_BE: 0, // Tag recorded alongside FEAR_OF_LOSS without double-penalizing the same move
      LOSS_AVERSION: -8,
      CHOKED_TRADE: -6,
      HOPE_AND_HOLD: -18,
      BROKEN_RULE: -15,
      GOOD_PARTIAL: 8,
      NEUTRAL_PARTIAL: 2,
      PROFIT_ANXIETY: -8,
      CONFIDENCE_ADD_CONTROLLED: 8,
      CONFIDENCE_ADD: 4,
      AVERAGING_DOWN_RISK: -15,
      PLAN_FOLLOWED: 12,
      RISK_ACCEPTED: 10,
      NEUTRAL_MANUAL_EXIT: 2,
      EARLY_EXIT: -6,
      EMOTIONAL_EXIT: -10,
    },
  });

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function formatDuration(ms) {
    if (ms == null || !Number.isFinite(ms) || ms < 0) return "an unknown duration";
    const totalSec = Math.round(ms / 1000);
    if (totalSec < 60) return `${totalSec}s`;
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
  }

  function fmtPx(n) {
    if (n == null || !Number.isFinite(n)) return "none";
    return Number(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function mergeConfig(customConfig) {
    if (!customConfig || typeof customConfig !== "object") return DEFAULT_CONFIG;
    return {
      ...DEFAULT_CONFIG,
      ...customConfig,
      deltas: {
        ...DEFAULT_CONFIG.deltas,
        ...(customConfig.deltas || {}),
      },
    };
  }

  function analyzeTrade(trade, customConfig) {
    const cfg = mergeConfig(customConfig);
    const tags = [];
    const reasons = [];
    const evidence = [];
    const factors = [];
    const appliedPenaltyCategories = new Set();

    function addTag(tag) {
      if (tag && !tags.includes(tag)) tags.push(tag);
    }

    function addEvidence(text) {
      if (text && !evidence.includes(text)) evidence.push(text);
    }

    function addFactorOnce(category, label, delta, detail) {
      if (delta < 0 && appliedPenaltyCategories.has(category)) {
        // Record detail in evidence/reasons without stacking duplicate penalties on one trade
        return;
      }
      if (delta < 0) appliedPenaltyCategories.add(category);
      factors.push({ label, delta, detail });
    }

    const slMods = Array.isArray(trade.slModifications) ? trade.slModifications : [];
    const partials = Array.isArray(trade.partials) ? trade.partials : [];
    const scaleIns = Array.isArray(trade.scaleIns) ? trade.scaleIns : [];
    const riskPlan = trade.riskPlan || {};
    const result = trade.result || {};
    const timing = trade.timing || {};
    const exitCtx = trade.exitContext || {};
    const exitReason = trade.exitReason || "MANUAL";
    const sign = trade.side === "short" ? -1 : 1;

    const realFinalSl = riskPlan.finalSl != null ? riskPlan.finalSl : riskPlan.initialSl != null ? riskPlan.initialSl : null;
    const realFinalTp = riskPlan.finalTp != null ? riskPlan.finalTp : riskPlan.initialTp != null ? riskPlan.initialTp : null;
    const totalHoldMs = timing.timeInTradeMs != null ? timing.timeInTradeMs : null;
    const totalHoldStr = formatDuration(totalHoldMs);

    // ─── SHORT-TRADE GUARD (< 15s default) ───────────────────────────────────
    if (totalHoldMs != null && totalHoldMs < cfg.shortTradeMinMs) {
      const factualItems = [
        `${trade.side === "short" ? "Short" : "Long"} ${trade.totalQuantity ?? ""} ${trade.symbol || "instrument"} held ${totalHoldStr} (${Math.round(totalHoldMs)} ms)`,
        `Entry ${fmtPx(trade.averageEntry)} -> Exit ${fmtPx(trade.finalExitPrice)} (${exitReason})`,
        `Final SL: ${fmtPx(realFinalSl)} · Final TP: ${realFinalTp != null ? fmtPx(realFinalTp) : "No TP"}`,
        `Net P&L: ${result.netPnl != null ? (result.netPnl >= 0 ? `+$${result.netPnl.toFixed(2)}` : `-$${Math.abs(result.netPnl).toFixed(2)}`) : "$0.00"}${result.rMultiple != null ? ` (${result.rMultiple >= 0 ? "+" : ""}${result.rMultiple}R)` : ""}`,
      ];
      if (slMods.length > 0) factualItems.push(`${slMods.length} SL adjustment(s) recorded`);
      if (partials.length > 0) factualItems.push(`${partials.length} partial exit(s) recorded`);
      if (scaleIns.length > 0) factualItems.push(`${scaleIns.length} scale-in(s) recorded`);

      const narrative = `Too short for a reliable behavioral read (${totalHoldStr}). ${factualItems.join(". ")}.`;
      return {
        verdict: "Too short for a reliable behavioral read",
        disciplineScore: null,
        tooShort: true,
        factors: [],
        tags: [],
        reasons: factualItems,
        evidence: factualItems,
        factualItems,
        primaryReason: "Too short for a reliable behavioral read",
        chokedTrade: false,
        narrative,
        thresholds: {
          shortTradeMinMs: cfg.shortTradeMinMs,
          disciplinedTrailMinTpPct: cfg.disciplinedTrailMinTpPct,
          disciplinedTrailMinR: cfg.disciplinedTrailMinR,
          earlyBeMaxR: cfg.earlyBeMaxR,
        },
      };
    }

    let chokedTrade = false;
    let primaryActionSummary = null;

    // ─── RULE 1, 2, 3: SL MANAGEMENT (WITH NO-TP R-PROGRESS FALLBACK) ────────
    for (const mod of slMods) {
      const pct = mod.progressTowardTpPct;
      const rProg = mod.rProgressAtMove;
      const hasTp = pct != null && mod.hasTpAtMove !== false;
      const elapsedStr = formatDuration(mod.timeSinceEntryMs);
      const band = mod.positionBand || (
        mod.positionRelativeToEntry === "breakeven"
          ? "AT_BREAK_EVEN"
          : mod.positionRelativeToEntry === "profit_locked"
            ? "IN_PROFIT"
            : "BEYOND_ENTRY"
      );

      if (mod.widened || mod.positionRelativeToEntry === "widened" || mod.cancelled) {
        addTag(TAGS.HOPE_AND_HOLD);
        addTag(TAGS.BROKEN_RULE);
        const reason = mod.cancelled
          ? `SL was cancelled (${fmtPx(mod.oldPrice)} -> none) ${elapsedStr} after entry, removing downside protection.`
          : `SL was widened against the position (${fmtPx(mod.oldPrice)} -> ${fmtPx(mod.newPrice)}) ${elapsedStr} after entry, violating the original risk plan.`;
        reasons.push(reason);
        addEvidence(mod.cancelled ? `cancelled SL ${elapsedStr} after entry` : `widened SL ${fmtPx(mod.oldPrice)} -> ${fmtPx(mod.newPrice)} at ${elapsedStr}`);
        addFactorOnce("HOPE_AND_HOLD", TAGS.HOPE_AND_HOLD, cfg.deltas.HOPE_AND_HOLD, reason);
        addFactorOnce("BROKEN_RULE", TAGS.BROKEN_RULE, cfg.deltas.BROKEN_RULE, "Widening or removing stop-loss is a serious risk-management breach.");
        if (!primaryActionSummary) {
          primaryActionSummary = {
            why: mod.cancelled
              ? "removed the stop-loss instead of accepting the planned risk"
              : `widened the stop-loss to ${fmtPx(mod.newPrice)} instead of accepting the planned risk`,
            when: hasTp ? `at ${pct}% of the way to TP` : rProg != null ? `at ${rProg}R open progress` : `at ${fmtPx(mod.marketPrice)}`,
            howLong: elapsedStr,
          };
        }
        continue;
      }

      if (band === "AT_BREAK_EVEN" || band === "IN_PROFIT" || mod.positionRelativeToEntry === "breakeven" || mod.positionRelativeToEntry === "profit_locked") {
        const isDisciplined = hasTp
          ? pct >= cfg.disciplinedTrailMinTpPct
          : rProg != null
            ? rProg >= cfg.disciplinedTrailMinR
            : false;
        const isFearEarly = hasTp
          ? pct < cfg.disciplinedTrailMinTpPct
          : rProg != null
            ? rProg < cfg.earlyBeMaxR
            : true;

        const targetDesc = band === "IN_PROFIT"
          ? `profit lock (${fmtPx(mod.newPrice)}${mod.lockedR ? `, +${mod.lockedR}R locked` : ""})`
          : `break-even (${fmtPx(mod.newPrice)})`;
        const progressDesc = hasTp
          ? `${pct}% toward TP`
          : rProg != null
            ? `${rProg >= 0 ? "+" : ""}${rProg}R open profit (no TP)`
            : "before price proved the move";

        if (isDisciplined) {
          addTag(TAGS.DISCIPLINED_TRAIL);
          const reason = `SL moved to ${targetDesc} after price reached ${progressDesc} (${elapsedStr} after entry).`;
          reasons.push(reason);
          addEvidence(`SL trailed to ${targetDesc} at ${progressDesc}`);
          addFactorOnce("DISCIPLINED_TRAIL", TAGS.DISCIPLINED_TRAIL, cfg.deltas.DISCIPLINED_TRAIL, reason);
          if (!primaryActionSummary) {
            primaryActionSummary = {
              why: `trailed the stop-loss to ${targetDesc} after price proved the move`,
              when: `at ${progressDesc}`,
              howLong: elapsedStr,
            };
          }
        } else if (isFearEarly) {
          addTag(TAGS.FEAR_OF_LOSS);
          addTag(TAGS.PREMATURE_BE);
          const reason = `SL moved to ${targetDesc} early at ${progressDesc} (${elapsedStr} after entry).`;
          reasons.push(reason);
          reasons.push("SL was tightened before price proved the move because of reluctance to take the loss.");
          addEvidence(`early SL to ${band === "IN_PROFIT" ? fmtPx(mod.newPrice) : "BE"} at ${progressDesc} (${elapsedStr})`);
          addFactorOnce("FEAR_OF_LOSS", TAGS.FEAR_OF_LOSS, cfg.deltas.FEAR_OF_LOSS, reason);
          if (!primaryActionSummary) {
            primaryActionSummary = {
              why: `moved the stop-loss to ${targetDesc} prematurely`,
              when: `at ${progressDesc}`,
              howLong: elapsedStr,
            };
          }
        } else {
          // No-TP mid-zone (between 0.5R and 1.0R): factual, neutral — no harsh penalty
          const reason = `SL moved to ${targetDesc} at ${progressDesc} (${elapsedStr} after entry).`;
          reasons.push(reason);
          addEvidence(`SL moved to ${targetDesc} at ${progressDesc}`);
        }
        continue;
      }

      if (mod.positionRelativeToEntry === "risk_reduced" && mod.trailed) {
        const isEarly = hasTp
          ? pct < cfg.earlyTightenMaxTpPct
          : rProg != null
            ? rProg < cfg.earlyTightenMaxR
            : true;
        if (isEarly) {
          addTag(TAGS.LOSS_AVERSION);
          const progressDesc = hasTp ? `${pct}% toward TP` : rProg != null ? `${rProg}R open` : elapsedStr;
          const reason = `SL tightened (${fmtPx(mod.oldPrice)} -> ${fmtPx(mod.newPrice)}) early at ${progressDesc} (${elapsedStr} after entry).`;
          reasons.push(reason);
          addEvidence(`SL tightened early at ${progressDesc}`);
          addFactorOnce("LOSS_AVERSION", TAGS.LOSS_AVERSION, cfg.deltas.LOSS_AVERSION, reason);

          const initRiskPts = riskPlan.initialRiskPoints;
          const newStopDist =
            trade.averageEntry != null ? Math.abs(trade.averageEntry - mod.newPrice) : null;
          const stoppedOutBeforeTp =
            exitReason === "SL" &&
            (result.plannedVsActualExit ? !result.plannedVsActualExit.hitPlannedTp : true);
          const tightStop =
            initRiskPts != null && initRiskPts > 0 && newStopDist != null
              ? newStopDist <= initRiskPts * cfg.chokedWickMaxStopDistRatio
              : false;

          if (stoppedOutBeforeTp && tightStop && !chokedTrade) {
            chokedTrade = true;
            const chokeReason = "Choked the trade: stopped out on a tight stop after early SL tightening before price could develop.";
            reasons.push(chokeReason);
            addEvidence("stopped out on tight stop after early SL tighten");
            addFactorOnce("CHOKED_TRADE", "CHOKED_TRADE", cfg.deltas.CHOKED_TRADE, chokeReason);
          }

          if (!primaryActionSummary) {
            primaryActionSummary = {
              why: chokedTrade
                ? "tightened the stop-loss early and choked the trade"
                : "tightened the stop-loss early out of loss aversion",
              when: `at ${progressDesc}`,
              howLong: elapsedStr,
            };
          }
        }
      }
    }

    // ─── RULE 4: PARTIALS (PLANNED / NEUTRAL / FEAR + RUNNER COMPARISON) ────
    let hasGoodPartial = false;
    for (let i = 0; i < partials.length; i++) {
      const p = partials[i];
      const pLabel = p.label || `Partial ${p.partialNumber || i + 1}`;
      const elapsedStr = formatDuration(p.timeSinceEntryMs);
      const cls =
        p.classification ||
        (p.atKeyLevel || p.liquiditySweep || p.plannedLevel || (p.rAtTime != null && p.rAtTime >= cfg.plannedPartialMinR)
          ? "PLANNED"
          : (p.rAtTime != null && p.rAtTime < 1.0) || (p.rAtTime == null && p.progressTowardTpPct != null && p.progressTowardTpPct < cfg.earlyPartialMaxTpPct)
            ? "FEAR"
            : "NEUTRAL");
      const evText = p.classificationEvidence || `${p.qty} @ ${fmtPx(p.price)} (${elapsedStr} after entry)`;
      const runnerNote = p.runnerComparison && p.runnerComparison.summary ? ` ${p.runnerComparison.summary}.` : "";

      if (cls === "PLANNED") {
        hasGoodPartial = true;
        addTag(TAGS.GOOD_PARTIAL);
        const reason = `${pLabel} (${p.qty} @ ${fmtPx(p.price)}): planned partial — ${evText}.${runnerNote}`;
        reasons.push(reason);
        addEvidence(`${pLabel}: ${evText}`);
        addFactorOnce(`GOOD_PARTIAL_${i}`, TAGS.GOOD_PARTIAL, cfg.deltas.GOOD_PARTIAL, reason);
      } else if (cls === "FEAR") {
        addTag(TAGS.PROFIT_ANXIETY);
        const reason = `${pLabel} (${p.qty} @ ${fmtPx(p.price)}): fear partial — ${evText}.${runnerNote}`;
        reasons.push(reason);
        addEvidence(`${pLabel} (fear): ${evText}`);
        addFactorOnce("PROFIT_ANXIETY", TAGS.PROFIT_ANXIETY, cfg.deltas.PROFIT_ANXIETY, reason);
        if (!primaryActionSummary) {
          primaryActionSummary = {
            why: `took an early fear partial (${evText})`,
            when: p.rAtTime != null ? `at ${p.rAtTime}R` : `at ${fmtPx(p.price)}`,
            howLong: elapsedStr,
          };
        }
      } else {
        addTag(TAGS.NEUTRAL_PARTIAL);
        const reason = `${pLabel} (${p.qty} @ ${fmtPx(p.price)}): neutral partial — ${evText}.${runnerNote}`;
        reasons.push(reason);
        addEvidence(`${pLabel} (neutral): ${evText}`);
        addFactorOnce(`NEUTRAL_PARTIAL_${i}`, TAGS.NEUTRAL_PARTIAL, cfg.deltas.NEUTRAL_PARTIAL, reason);
      }
    }

    // ─── RULE 5: SCALE-INS (CONVICTION IN PROFIT VS AVERAGING RISK) ──────────
    for (const add of scaleIns) {
      const elapsedStr = formatDuration(add.timeSinceEntryMs);
      const rTxt = add.rAtTime != null ? ` (${add.rAtTime >= 0 ? "+" : ""}${add.rAtTime}R)` : "";
      if (!add.inProfitAtAdd) {
        addTag(TAGS.AVERAGING_DOWN_RISK);
        const reason = `Added +${add.qty} @ ${fmtPx(add.price)} while in drawdown${rTxt} (${elapsedStr} after entry), increasing exposure against an unproven thesis.`;
        reasons.push(reason);
        addEvidence(`scaled in +${add.qty} @ ${fmtPx(add.price)} in drawdown${rTxt}`);
        addFactorOnce("AVERAGING_DOWN_RISK", TAGS.AVERAGING_DOWN_RISK, cfg.deltas.AVERAGING_DOWN_RISK, reason);
        if (!primaryActionSummary) {
          primaryActionSummary = {
            why: "averaged into a losing position instead of waiting for confirmation",
            when: `while in drawdown (${add.unrealizedPointsAtAdd} pts)`,
            howLong: elapsedStr,
          };
        }
      } else if (add.slAtOrBeyondBeAtAdd) {
        addTag(TAGS.CONFIDENCE_ADD);
        const reason = `Controlled conviction scale-in (+${add.qty} @ ${fmtPx(add.price)}) in profit${rTxt} with SL at/beyond break-even (${elapsedStr} after entry).`;
        reasons.push(reason);
        addEvidence(`conviction add +${add.qty} in profit with SL>=BE`);
        addFactorOnce("CONFIDENCE_ADD", TAGS.CONFIDENCE_ADD, cfg.deltas.CONFIDENCE_ADD_CONTROLLED, reason);
      } else {
        addTag(TAGS.CONFIDENCE_ADD);
        const reason = `Conviction scale-in (+${add.qty} @ ${fmtPx(add.price)}) added in profit${rTxt} ${elapsedStr} after entry.`;
        reasons.push(reason);
        addEvidence(`conviction add +${add.qty} in profit${rTxt}`);
        addFactorOnce("CONFIDENCE_ADD", TAGS.CONFIDENCE_ADD, cfg.deltas.CONFIDENCE_ADD, reason);
      }
    }

    // ─── RULE 6: EXIT REASON ─────────────────────────────────────────────────
    if (exitReason === "TP") {
      addTag(TAGS.PLAN_FOLLOWED);
      const reason = `Target hit as planned at ${fmtPx(trade.finalExitPrice)}.`;
      reasons.push(reason);
      addEvidence(`hit planned TP at ${fmtPx(trade.finalExitPrice)}`);
      addFactorOnce("PLAN_FOLLOWED", TAGS.PLAN_FOLLOWED, cfg.deltas.PLAN_FOLLOWED, reason);
    } else if (exitReason === "SL") {
      if (!tags.includes(TAGS.BROKEN_RULE) && !tags.includes(TAGS.PREMATURE_BE) && !chokedTrade) {
        addTag(TAGS.RISK_ACCEPTED);
        const reason = `Stop-loss executed at ${fmtPx(trade.finalExitPrice)} (final SL ${fmtPx(realFinalSl)}); predefined risk respected.`;
        reasons.push(reason);
        addEvidence(`honored SL at ${fmtPx(trade.finalExitPrice)}`);
        addFactorOnce("RISK_ACCEPTED", TAGS.RISK_ACCEPTED, cfg.deltas.RISK_ACCEPTED, reason);
      }
    } else if (exitReason === "MANUAL") {
      const pva = result.plannedVsActualExit || {};
      const capturedPct = pva.capturedPlannedMovePct;
      const msSinceMae = exitCtx.msSinceMae ?? timing.msSinceMae ?? null;
      const maePts = result.mae ? result.mae.points : 0;

      const atLevel = Boolean(exitCtx.atKeyLevel || exitCtx.plannedLevel || exitCtx.liquiditySweep);
      const nearPlannedTime =
        exitCtx.plannedDurationMs != null &&
        exitCtx.plannedDurationMs > 0 &&
        timing.timeInTradeMs >= exitCtx.plannedDurationMs * 0.8 &&
        timing.timeInTradeMs <= exitCtx.plannedDurationMs * 1.25;
      const drawdownScare =
        msSinceMae != null && msSinceMae <= cfg.drawdownScareWindowMs && maePts > 0;
      const afterDisciplinedPartial = hasGoodPartial && !drawdownScare;
      const nearTp = capturedPct != null && capturedPct >= cfg.neutralManualMinTpPct;
      const noTp = realFinalTp == null;

      const evidenceParts = [];
      if (capturedPct != null) evidenceParts.push(`exited at ${Math.round(capturedPct)}% of planned reward`);
      else if (result.rMultiple != null) evidenceParts.push(`manual exit at ${result.rMultiple >= 0 ? "+" : ""}${result.rMultiple}R (${fmtPx(trade.finalExitPrice)})`);
      else evidenceParts.push(`manual exit at ${fmtPx(trade.finalExitPrice)}`);
      if (msSinceMae != null && maePts > 0) evidenceParts.push(`${formatDuration(msSinceMae)} after MAE`);
      if (atLevel) evidenceParts.push(exitCtx.liquiditySweep ? "at liquidity sweep" : "at key level");
      if (afterDisciplinedPartial) evidenceParts.push("after planned partial");
      const evidenceSummary = evidenceParts.join(", ");
      addEvidence(evidenceSummary);

      if (noTp || atLevel || afterDisciplinedPartial || nearPlannedTime || nearTp) {
        addTag(TAGS.NEUTRAL_MANUAL_EXIT);
        const reason = `Manual exit (${evidenceSummary}) after ${totalHoldStr}${noTp ? " (no TP set)" : ""}.`;
        reasons.push(reason);
        addFactorOnce("NEUTRAL_MANUAL_EXIT", TAGS.NEUTRAL_MANUAL_EXIT, cfg.deltas.NEUTRAL_MANUAL_EXIT, reason);
        if (!primaryActionSummary) {
          primaryActionSummary = {
            why: `closed the position manually (${evidenceSummary})`,
            when: capturedPct != null ? `at ${capturedPct}% of the planned move` : `at ${fmtPx(trade.finalExitPrice)}`,
            howLong: totalHoldStr,
          };
        }
      } else {
        const isFarFromTp = capturedPct != null && capturedPct < cfg.earlyExitMaxTpPct;
        const isLossBeforeSl =
          riskPlan.initialSl != null &&
          (trade.finalExitPrice - trade.averageEntry) * sign < 0 &&
          (trade.finalExitPrice - riskPlan.initialSl) * sign > 0;

        if (drawdownScare || isLossBeforeSl || (isFarFromTp && (tags.includes(TAGS.PROFIT_ANXIETY) || tags.includes(TAGS.FEAR_OF_LOSS)))) {
          addTag(TAGS.EMOTIONAL_EXIT);
          if (isFarFromTp) addTag(TAGS.EARLY_EXIT);
          const reason = `Emotional manual exit (${evidenceSummary}) after ${totalHoldStr} before final SL (${fmtPx(realFinalSl)}) or TP (${fmtPx(realFinalTp)}).`;
          reasons.push(reason);
          addFactorOnce("EMOTIONAL_EXIT", TAGS.EMOTIONAL_EXIT, cfg.deltas.EMOTIONAL_EXIT, reason);
          if (!primaryActionSummary) {
            primaryActionSummary = {
              why: drawdownScare
                ? `exited manually shortly after a drawdown scare (${evidenceSummary})`
                : `exited manually before planned SL or TP (${evidenceSummary})`,
              when: capturedPct != null ? `at ${capturedPct}% of the planned move` : `at ${fmtPx(trade.finalExitPrice)}`,
              howLong: totalHoldStr,
            };
          }
        } else if (isFarFromTp) {
          addTag(TAGS.EARLY_EXIT);
          const reason = `Early manual exit (${evidenceSummary}) ahead of TP (${fmtPx(realFinalTp)}) after ${totalHoldStr}.`;
          reasons.push(reason);
          addFactorOnce("EARLY_EXIT", TAGS.EARLY_EXIT, cfg.deltas.EARLY_EXIT, reason);
          if (!primaryActionSummary) {
            primaryActionSummary = {
              why: `exited early ahead of TP (${evidenceSummary})`,
              when: `at ${capturedPct}% of the planned move`,
              howLong: totalHoldStr,
            };
          }
        } else {
          addTag(TAGS.EARLY_EXIT);
          const reason = `Manual exit (${evidenceSummary}) after ${totalHoldStr} ahead of TP (${fmtPx(realFinalTp)}).`;
          reasons.push(reason);
          addFactorOnce("EARLY_EXIT", TAGS.EARLY_EXIT, cfg.deltas.EARLY_EXIT, reason);
          if (!primaryActionSummary) {
            primaryActionSummary = {
              why: `took profit manually ahead of TP (${evidenceSummary})`,
              when: capturedPct != null ? `at ${capturedPct}% of the planned move` : `at ${fmtPx(trade.finalExitPrice)}`,
              howLong: totalHoldStr,
            };
          }
        }
      }
    }

    // ─── RULE 7: DISCIPLINE SCORE & DATA-CONSISTENT NARRATIVE ────────────────
    const rawScore = factors.reduce((sum, f) => sum + f.delta, cfg.baseScore);
    const disciplineScore = Math.max(0, Math.min(100, Math.round(rawScore)));

    let verdict;
    if (tags.includes(TAGS.BROKEN_RULE)) {
      verdict = "Rule Breach — Widened Risk";
    } else if (disciplineScore >= 80) {
      verdict = "Disciplined Execution";
    } else if (disciplineScore >= 55) {
      verdict = "Mixed Discipline";
    } else {
      verdict = "Emotion-Driven Management";
    }

    const actualR = result.rMultiple;
    const plannedR = riskPlan.plannedRR;
    let rImpactText;
    if (actualR != null && plannedR != null) {
      if (tags.includes(TAGS.HOPE_AND_HOLD) && actualR < -1) {
        rImpactText = `widening the stop cost an extra ${round2(Math.abs(actualR) - 1)}R beyond the planned 1R risk (actual ${actualR}R vs -1R planned)`;
      } else if (exitReason === "TP") {
        rImpactText = `holding to plan captured ${actualR}R against a planned ${plannedR}R target`;
      } else if (exitReason === "SL" && (tags.includes(TAGS.PREMATURE_BE) || chokedTrade)) {
        const savedVsFullStop = round2(actualR - -1);
        rImpactText = `this realized ${actualR}R (${savedVsFullStop >= 0 ? `+${savedVsFullStop}R` : `${savedVsFullStop}R`} vs a full -1R stop-out)`;
      } else if (exitReason === "MANUAL") {
        rImpactText = `closing manually realized ${actualR}R against a ${plannedR}R plan`;
      } else if (exitReason === "SL") {
        rImpactText = `honoring the stop capped the outcome at ${actualR}R`;
      } else {
        rImpactText = `net outcome was ${actualR}R versus a ${plannedR}R plan`;
      }
    } else if (actualR != null) {
      rImpactText = `net outcome was ${actualR >= 0 ? "+" : ""}${actualR}R (no TP set)`;
    } else {
      rImpactText = `net P&L was ${result.netPnl != null ? (result.netPnl >= 0 ? `+$${result.netPnl.toFixed(2)}` : `-$${Math.abs(result.netPnl).toFixed(2)}`) : "$0.00"}`;
    }

    const levelsNote = `Final levels: SL ${fmtPx(realFinalSl)}, TP ${realFinalTp != null ? fmtPx(realFinalTp) : "No TP"}.`;
    let narrative;
    if (primaryActionSummary) {
      narrative =
        `On this ${trade.side || "trade"} in ${trade.symbol || "instrument"} (held ${totalHoldStr}), the trader ${primaryActionSummary.why} ` +
        `${primaryActionSummary.when}, ${primaryActionSummary.howLong} after entry. ` +
        `In R terms, ${rImpactText}. ${levelsNote}`;
    } else if (exitReason === "TP") {
      narrative =
        `On this ${trade.side || "trade"} in ${trade.symbol || "instrument"} (held ${totalHoldStr}), the trader followed the plan without premature interference and let price hit take-profit at ${fmtPx(trade.finalExitPrice)}. ` +
        `In R terms, ${rImpactText}. ${levelsNote}`;
    } else if (exitReason === "SL") {
      narrative =
        `On this ${trade.side || "trade"} in ${trade.symbol || "instrument"} (held ${totalHoldStr}), the trader accepted the predefined risk and allowed the stop-loss at ${fmtPx(trade.finalExitPrice)} to execute without widening it. ` +
        `In R terms, ${rImpactText}. ${levelsNote}`;
    } else {
      narrative =
        `This ${trade.side || "trade"} in ${trade.symbol || "instrument"} was held for ${totalHoldStr} and closed at ${fmtPx(trade.finalExitPrice)} (${exitReason}). ` +
        `In R terms, ${rImpactText}. ${levelsNote}`;
    }

    return {
      verdict,
      disciplineScore,
      tooShort: false,
      factors,
      tags,
      reasons,
      evidence,
      primaryReason: reasons[0] || narrative,
      chokedTrade,
      narrative,
      thresholds: {
        shortTradeMinMs: cfg.shortTradeMinMs,
        disciplinedTrailMinTpPct: cfg.disciplinedTrailMinTpPct,
        disciplinedTrailMinR: cfg.disciplinedTrailMinR,
        earlyBeMaxR: cfg.earlyBeMaxR,
        earlyTightenMaxTpPct: cfg.earlyTightenMaxTpPct,
        earlyPartialMaxTpPct: cfg.earlyPartialMaxTpPct,
        neutralManualMinTpPct: cfg.neutralManualMinTpPct,
        earlyExitMaxTpPct: cfg.earlyExitMaxTpPct,
        drawdownScareWindowMs: cfg.drawdownScareWindowMs,
      },
    };
  }

  return {
    TAGS,
    DEFAULT_CONFIG,
    formatDuration,
    analyzeTrade,
  };
});
