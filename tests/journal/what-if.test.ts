import assert from "node:assert/strict";
import {
  analyzeStopForDay,
  bootstrapDeltaConfidence,
  computeStopTargetMatrix,
  findBestTestedRules,
  simulateEmpiricalRiskLadder,
  whatIfReplay,
} from "../../src/lib/review/what-if.ts";
import type { JournalEntry } from "../../src/lib/types.ts";

function makeEntry(
  id: string,
  date: string,
  entryTime: string,
  exitTime: string,
  pnl: number,
  rr: number | null,
): JournalEntry {
  return {
    id,
    date,
    entryTime,
    exitTime,
    pnl,
    rr,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    notes: "",
    images: [],
    createdAt: 1,
    updatedAt: 1,
  };
}

/* ================================================================== */
/*  1. Hand-worked 3-day example: each rule alone, combined, all off  */
/* ================================================================== */
{
  const threeDayEntries: JournalEntry[] = [
    // Day 1: actual = -$750, -3.0R
    makeEntry("d1-t1", "2026-10-01", "09:30", "09:40", -250, -1.0),
    makeEntry("d1-t2", "2026-10-01", "09:45", "09:55", -200, -0.8),
    makeEntry("d1-t3", "2026-10-01", "10:30", "10:45", -300, -1.2),

    // Day 2: actual = +$370, +1.85R
    makeEntry("d2-t1", "2026-10-02", "09:35", "09:50", 420, 2.1),
    makeEntry("d2-t2", "2026-10-02", "10:20", "10:35", -150, -0.75),
    makeEntry("d2-t3", "2026-10-02", "11:00", "11:15", 100, 0.5),

    // Day 3: actual = +$300, +1.5R
    makeEntry("d3-t1", "2026-10-03", "09:30", "09:40", -150, -0.75),
    makeEntry("d3-t2", "2026-10-03", "09:45", "09:55", 350, 1.75),
    makeEntry("d3-t3", "2026-10-03", "10:10", "10:25", 200, 1.0),
    makeEntry("d3-t4", "2026-10-03", "10:40", "10:50", -100, -0.5),
  ];

  // A. All rules OFF => simulated equals actual identically
  const allOff = whatIfReplay(threeDayEntries, {}, 50000);
  assert.equal(allOff.baselineTotalUsd, -80);
  assert.equal(allOff.replayedTotalUsd, -80);
  assert.equal(allOff.deltaUsd, 0);
  assert.equal(allOff.baselineTotalR, 0.35);
  assert.equal(allOff.replayedTotalR, 0.35);
  assert.equal(allOff.deltaR, 0);
  assert.equal(allOff.skippedTradeIds.length, 0);
  assert.equal(allOff.daysChanged, 0);
  assert.equal(allOff.actualMetrics.maxDrawdownUsd, 750);
  assert.equal(allOff.simulatedMetrics.maxDrawdownUsd, 750);
  assert.equal(allOff.actualMetrics.profitFactor, allOff.simulatedMetrics.profitFactor);
  assert.equal(allOff.actualMetrics.avgR, allOff.simulatedMetrics.avgR);
  assert.deepEqual(allOff.replayed, allOff.baseline);

  // B. Daily loss limit (-$400) alone: breaching trade d1-t2 is NEVER trimmed
  const dailyLoss = whatIfReplay(threeDayEntries, { maxDailyLossUsd: 400 }, 50000);
  assert.deepEqual(dailyLoss.skippedTradeIds, ["d1-t3"]);
  assert.equal(dailyLoss.dailyComparison[0]!.simulatedPnl, -450); // -250 + -200, NOT clamped to -400
  assert.equal(dailyLoss.replayedTotalUsd, 220); // -450 + 370 + 300
  assert.equal(dailyLoss.deltaUsd, 300);
  assert.equal(dailyLoss.daysChanged, 1);
  assert.equal(dailyLoss.simulatedMetrics.maxDrawdownUsd, 450);

  // C. Daily profit cap (+$400) alone: breaching trade d2-t1 (+420) is NEVER trimmed;
  //    Day 3 also hits +$400 after d3-t3 (-150 + 350 + 200 = +400), skipping d3-t4 (-100).
  const profitCap = whatIfReplay(threeDayEntries, { dailyProfitCapUsd: 400 }, 50000);
  assert.deepEqual(profitCap.skippedTradeIds, ["d2-t2", "d2-t3", "d3-t4"]);
  assert.equal(profitCap.dailyComparison[1]!.simulatedPnl, 420); // NOT clamped to +400
  assert.equal(profitCap.dailyComparison[2]!.simulatedPnl, 400); // -150 + 350 + 200
  assert.equal(profitCap.replayedTotalUsd, 70); // -750 + 420 + 400
  assert.equal(profitCap.deltaUsd, 150);
  assert.equal(profitCap.daysChanged, 2);

  // D. Max trades per day (2) alone
  const maxTrades = whatIfReplay(threeDayEntries, { maxTradesPerDay: 2 }, 50000);
  assert.deepEqual(maxTrades.skippedTradeIds, ["d1-t3", "d2-t3", "d3-t3", "d3-t4"]);
  assert.equal(maxTrades.replayedTotalUsd, 20); // -450 + 270 + 200
  assert.equal(maxTrades.deltaUsd, 100);
  assert.equal(maxTrades.daysChanged, 3);

  // E. Consecutive losses (2) alone
  const consecLoss = whatIfReplay(threeDayEntries, { stopAfterConsecutiveLosses: 2 }, 50000);
  assert.deepEqual(consecLoss.skippedTradeIds, ["d1-t3"]);
  assert.equal(consecLoss.replayedTotalUsd, 220);
  assert.equal(consecLoss.deltaUsd, 300);
  assert.equal(consecLoss.daysChanged, 1);

  // F. Cooldown after loss (15 min) alone
  const cooldown = whatIfReplay(threeDayEntries, { minWaitAfterLossMinutes: 15 }, 50000);
  assert.deepEqual(cooldown.skippedTradeIds, ["d1-t2", "d3-t2"]);
  assert.equal(cooldown.replayedTotalUsd, -230); // (-250 - 300) + 370 + (-150 + 200 - 100)
  assert.equal(cooldown.deltaUsd, -150);
  assert.equal(cooldown.daysChanged, 2);

  // G. All 5 rules combined — verifies skipped trades do NOT count toward later rules
  const combined = whatIfReplay(
    threeDayEntries,
    {
      maxDailyLossUsd: 400,
      dailyProfitCapUsd: 400,
      maxTradesPerDay: 2,
      stopAfterConsecutiveLosses: 2,
      minWaitAfterLossMinutes: 15,
    },
    50000,
  );
  assert.deepEqual(combined.keptTradeIds, ["d1-t1", "d1-t3", "d2-t1", "d3-t1", "d3-t3"]);
  assert.deepEqual(combined.skippedTradeIds, ["d1-t2", "d2-t2", "d2-t3", "d3-t2", "d3-t4"]);
  assert.equal(combined.dailyComparison[0]!.simulatedPnl, -550);
  assert.equal(combined.dailyComparison[1]!.simulatedPnl, 420);
  assert.equal(combined.dailyComparison[2]!.simulatedPnl, 50);
  assert.equal(combined.replayedTotalUsd, -80);
  assert.equal(combined.deltaUsd, 0);
  assert.equal(combined.daysChanged, 3);
  assert.equal(combined.simulatedMetrics.maxDrawdownUsd, 550);
  assert.equal(combined.actualMetrics.maxDrawdownUsd, 750);
}

/* ================================================================== */
/*  2. Zero-division / empty / missing-R safety (never NaN/Infinity)   */
/* ================================================================== */
{
  const empty = whatIfReplay([], { maxDailyLossUsd: 300 }, 50000);
  assert.equal(empty.actualMetrics.profitFactor, null);
  assert.equal(empty.actualMetrics.avgR, null);
  assert.equal(empty.actualMetrics.winRate, null);

  const allWinsNoR = [
    makeEntry("w1", "2026-10-01", "09:30", "09:45", 200, null),
    makeEntry("w2", "2026-10-02", "09:30", "09:45", 300, null),
  ];
  const res = whatIfReplay(allWinsNoR, {}, 50000);
  assert.equal(res.actualMetrics.profitFactor, null); // no losses => no divide by zero
  assert.equal(res.actualMetrics.avgR, null); // no R tracked => null, not 0
  assert.equal(res.actualMetrics.winRate, 1);
}

/* ================================================================== */
/*  3. Bootstrap Confidence (10,000 seeded whole-day resamples)        */
/* ================================================================== */
{
  // Under 20 changed days => always "low_data"
  const low = bootstrapDeltaConfidence([100, 100, 100, 100, 100], 5);
  assert.equal(low.verdict, "low_data");
  assert.equal(low.iterations, 10000);

  // 25 consistently positive days => "proven" (95% CI strictly above 0)
  const strongDeltas = Array.from({ length: 25 }, () => 150);
  const provenA = bootstrapDeltaConfidence(strongDeltas, 25, { seed: 20260401 });
  const provenB = bootstrapDeltaConfidence(strongDeltas, 25, { seed: 20260401 });
  assert.equal(provenA.verdict, "proven");
  assert.ok(provenA.ciLow !== null && provenA.ciLow > 0);
  assert.deepEqual(provenA, provenB); // deterministic fixed seed

  // 30 noisy days centered around 0 => "not_proven" (95% CI spans 0)
  const noisy = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? 120 : -110));
  const notProven = bootstrapDeltaConfidence(noisy, 30, { seed: 20260401 });
  assert.equal(notProven.verdict, "not_proven");
  assert.ok(notProven.ciLow !== null && notProven.ciLow <= 0);
  assert.ok(notProven.ciHigh !== null && notProven.ciHigh >= 0);
}

/* ================================================================== */
/*  4. 70/30 Out-of-Sample Best Tested Rule Discovery                  */
/* ================================================================== */
{
  // Build 40 days where trade #1 wins +$200 and trade #2 always tilts -$300
  const entries: JournalEntry[] = [];
  for (let d = 1; d <= 40; d++) {
    const day = `2026-10-${String(d).padStart(2, "0")}`;
    entries.push(makeEntry(`t1-${d}`, day, "09:30", "09:45", 200, 1.0));
    entries.push(makeEntry(`t2-${d}`, day, "10:00", "10:15", -300, -1.5));
  }
  const best = findBestTestedRules(entries, 50000);
  assert.equal(best.trainDays, 28); // 70% of 40
  assert.equal(best.testDays, 12); // 30% of 40
  assert.equal(best.foundImprovement, true);
  assert.equal(best.inSampleDeltaUsd, 28 * 300);
  assert.equal(best.outOfSampleDeltaUsd, 12 * 300);
  assert.equal(best.outOfSampleDaysChanged, 12);
  assert.equal(best.outOfSampleConfidence.verdict, "low_data"); // 12 < 20 changed days

  // Stop x Target matrix never trims single-trade days
  const singleTrade = [
    makeEntry("s1", "2026-10-01", "09:30", "09:45", -500, -2.5),
    makeEntry("s2", "2026-10-02", "09:30", "09:45", 800, 4.0),
  ];
  const mat = computeStopTargetMatrix(singleTrade, [null, 300], [null, 500]);
  assert.equal(mat.rows[1]![1]!.deltaUsd, 0);
  assert.equal(mat.bestCell, null);
}

/* ================================================================== */
/*  5. Empirical Real-R Risk-Size Simulation (10,000 seeded runs)      */
/* ================================================================== */
{
  const entries: JournalEntry[] = [];
  for (let d = 1; d <= 20; d++) {
    const day = `2026-11-${String(d).padStart(2, "0")}`;
    entries.push(makeEntry(`r1-${d}`, day, "09:30", "09:45", 300, 1.5));
    entries.push(makeEntry(`r2-${d}`, day, "10:30", "10:45", -200, -1.0));
  }

  const firm = {
    targetUsd: 3000,
    maxDrawdownUsd: 2000,
    drawdownMode: "eod" as const,
    lockProfitUsd: 2100,
    dailyLossLimitUsd: 1000,
  };

  const simA = simulateEmpiricalRiskLadder(entries, firm, [200, 500], { runs: 10000, maxDays: 60, seed: 42 });
  const simB = simulateEmpiricalRiskLadder(entries, firm, [200, 500], { runs: 10000, maxDays: 60, seed: 42 });
  assert.deepEqual(simA, simB); // deterministic
  assert.equal(simA.rSampleCount, 40);
  assert.equal(simA.runs, 10000);
  assert.equal(simA.rungs.length, 2);
  for (const rung of simA.rungs) {
    const sum = Math.round((rung.passPct + rung.failPct + rung.unfinishedPct) * 10) / 10;
    assert.equal(sum, 100);
  }

  // No R data => returns empty rungs cleanly without inventing values
  const noR = [makeEntry("nr1", "2026-11-01", "09:30", "09:45", 200, null)];
  const emptySim = simulateEmpiricalRiskLadder(noR, firm, [200], { runs: 1000 });
  assert.equal(emptySim.rungs.length, 0);
  assert.equal(emptySim.rSampleCount, 0);
}

/* ================================================================== */
/*  6. Stop-for-the-Day: Saved - Missed = Result for EVERY combo       */
/* ================================================================== */
{
  const multiDayEntries: JournalEntry[] = [
    makeEntry("m1-1", "2026-12-01", "09:30", "09:40", -250.45, -1.0),
    makeEntry("m1-2", "2026-12-01", "09:45", "09:55", -200.15, -0.8),
    makeEntry("m1-3", "2026-12-01", "10:05", "10:15", -300.40, -1.2),
    makeEntry("m1-4", "2026-12-01", "10:30", "10:45", 410.25, 1.6),
    makeEntry("m2-1", "2026-12-02", "09:35", "09:50", 420.50, 2.1),
    makeEntry("m2-2", "2026-12-02", "10:20", "10:35", -150.20, -0.75),
    makeEntry("m2-3", "2026-12-02", "11:00", "11:15", 100.10, 0.5),
    makeEntry("m3-1", "2026-12-03", "09:30", "09:40", 180.00, 0.9),
    makeEntry("m3-2", "2026-12-03", "09:45", "09:55", 350.80, 1.75),
    makeEntry("m3-3", "2026-12-03", "10:10", "10:25", 240.30, 1.2),
    makeEntry("m3-4", "2026-12-03", "10:40", "10:50", -95.60, -0.48),
    makeEntry("m4-1", "2026-12-04", "09:30", "09:45", -480.00, -2.0),
    makeEntry("m4-2", "2026-12-04", "10:15", "10:30", 620.00, 2.6),
  ];

  const stopLevels: (number | null)[] = [null, 200, 400, 500, 750];
  const targetLevels: (number | null)[] = [null, 300, 450, 600, 800];
  const mat = computeStopTargetMatrix(multiDayEntries, stopLevels, targetLevels);

  for (let r = 0; r < stopLevels.length; r++) {
    for (let c = 0; c < targetLevels.length; c++) {
      const cell = mat.rows[r]![c]!;
      const breakdown = analyzeStopForDay(multiDayEntries, cell.stopUsd, cell.targetUsd);
      const diff = Math.round((breakdown.lossesAvoidedUsd - breakdown.winnersMissedUsd) * 100) / 100;
      assert.equal(diff, breakdown.resultUsd, `Saved - Missed != Result for ${cell.stopUsd}/${cell.targetUsd}`);
      assert.equal(breakdown.resultUsd, cell.deltaUsd, `Result != Matrix delta for ${cell.stopUsd}/${cell.targetUsd}`);
      assert.equal(breakdown.daysChanged, cell.daysChanged);
      assert.equal(breakdown.changedDays.length, cell.daysChanged);

      for (let i = 1; i < breakdown.changedDays.length; i++) {
        assert.ok(
          Math.abs(breakdown.changedDays[i - 1]!.deltaPnl) >= Math.abs(breakdown.changedDays[i]!.deltaPnl),
          "changedDays must be sorted biggest effect first",
        );
      }
    }
  }

  const stop400 = analyzeStopForDay(multiDayEntries, 400, null);
  const day4 = stop400.changedDays.find((d) => d.date === "2026-12-04");
  assert.ok(day4);
  assert.equal(day4.trades.length, 2);
  assert.equal(day4.trades[0]!.skipped, false);
  assert.equal(day4.trades[1]!.skipped, true);
  assert.equal(day4.deltaPnl, -620);
}
