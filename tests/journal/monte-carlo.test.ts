import assert from "node:assert/strict";
import { monteCarloRulesFromPreset, runMonteCarlo } from "../../src/lib/lab/monte-carlo.ts";
import { PROP_PRESETS } from "../../src/lib/prop-presets.ts";

{
  // 100% win rate passes immediately
  const alwaysWin = runMonteCarlo({
    targetUsd: 3000,
    maxDrawdownUsd: 2000,
    drawdownMode: "eod",
    winRate: 1,
    avgWinR: 1.5,
    riskPerTradeUsd: 500,
    tradesPerDay: 2,
    runs: 50,
    maxDays: 20,
    seed: 1,
  });
  assert.equal(alwaysWin.passRatePct, 100);
  assert.equal(alwaysWin.failRatePct, 0);
  assert.ok(alwaysWin.medianDaysToPass !== null && alwaysWin.medianDaysToPass <= 3);

  // 0% win rate fails
  const alwaysLose = runMonteCarlo({
    targetUsd: 3000,
    maxDrawdownUsd: 2000,
    drawdownMode: "static",
    winRate: 0,
    avgWinR: 2,
    riskPerTradeUsd: 500,
    tradesPerDay: 2,
    runs: 50,
    maxDays: 20,
    seed: 1,
  });
  assert.equal(alwaysLose.passRatePct, 0);
  assert.equal(alwaysLose.failRatePct, 100);

  // Preset adapter works on real Topstep 50K preset
  const preset = PROP_PRESETS.find((p) => p.firmId === "topstep" && p.sizeLabel === "$50K" && p.profitTarget != null);
  assert.ok(preset);
  const rules = monteCarloRulesFromPreset(preset);
  const sim = runMonteCarlo({
    ...rules,
    winRate: 0.46,
    avgWinR: 1.6,
    riskPerTradeUsd: 250,
    tradesPerDay: 4,
    runs: 200,
  });
  assert.ok(sim.samplePaths.length > 0);
  assert.equal(sim.sensitivities.length, 3);
}
