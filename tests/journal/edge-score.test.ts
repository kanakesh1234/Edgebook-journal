import assert from "node:assert/strict";
import {
  computeEdgeScore,
  scoreRatioSmooth,
  scoreRecoveryFactor,
  type EdgeScoreTradeLike,
} from "@/lib/edge-score";

function trade(date: string, pnl: number, createdAt = 1): EdgeScoreTradeLike {
  return { date, pnl, createdAt };
}

/* 1. Empty trades */
{
  const res = computeEdgeScore([], { startingBalance: 50000 });
  assert.equal(res.score, 0);
  assert.equal(res.tier, "No data");
  assert.equal(res.tradeCount, 0);
  assert.equal(res.isReliable, false);
  assert.equal(res.metrics.length, 6);
  const weightSum = res.metrics.reduce((s, m) => s + m.weight, 0);
  assert.equal(weightSum, 100);
  for (const m of res.metrics) {
    assert.ok(Number.isFinite(m.score) && m.score >= 0 && m.score <= 100);
  }
}

/* 2. Low sample (< 5 closed trades) */
{
  const res = computeEdgeScore(
    [trade("2026-12-10", 200), trade("2026-12-11", -100), trade("2026-12-12", 250)],
    { startingBalance: 50000 },
  );
  assert.equal(res.tradeCount, 3);
  assert.equal(res.isReliable, false);
  assert.ok(res.score > 0 && res.score <= 100);
}

/* 3. All winning trades across multiple identical days (zero losses, zero drawdown -> 100) */
{
  const trades = [
    trade("2026-12-01", 300),
    trade("2026-12-02", 300),
    trade("2026-12-03", 300),
    trade("2026-12-04", 300),
    trade("2026-12-05", 300),
  ];
  const res = computeEdgeScore(trades, { startingBalance: 50000 });
  assert.equal(res.isReliable, true);
  assert.equal(res.score, 100);
  assert.equal(res.tier, "Elite");
  const pf = res.metrics.find((m) => m.key === "profitFactor")!;
  const wl = res.metrics.find((m) => m.key === "avgWinLoss")!;
  const dd = res.metrics.find((m) => m.key === "maxDrawdown")!;
  const rf = res.metrics.find((m) => m.key === "recoveryFactor")!;
  assert.equal(pf.score, 100);
  assert.equal(pf.rawDisplay, "∞");
  assert.equal(wl.score, 100);
  assert.equal(dd.score, 100);
  assert.equal(rf.score, 100);
}

/* 4. All losing trades -> low bounded score, zero NaN/Infinity */
{
  const trades = [
    trade("2026-12-01", -200),
    trade("2026-12-02", -300),
    trade("2026-12-03", -250),
    trade("2026-12-04", -150),
    trade("2026-12-05", -100),
  ];
  const res = computeEdgeScore(trades, { startingBalance: 10000 });
  assert.equal(res.isReliable, true);
  assert.ok(Number.isFinite(res.score));
  assert.ok(res.score >= 0 && res.score <= 20, `expected <= 20 for all losers, got ${res.score}`);
  assert.equal(res.tier, "Developing");
  const cons = res.metrics.find((m) => m.key === "consistency")!;
  assert.equal(cons.score, 0);
  const rf = res.metrics.find((m) => m.key === "recoveryFactor")!;
  assert.equal(rf.score, 0);
}

/* 5. Smooth interpolation below 1.8 PF / Avg W:L (no harsh cliff to 20) */
{
  const s179 = scoreRatioSmooth(1.79);
  const s180 = scoreRatioSmooth(1.8);
  const s150 = scoreRatioSmooth(1.5);
  const s090 = scoreRatioSmooth(0.9);
  const s000 = scoreRatioSmooth(0);
  assert.equal(s000, 0);
  assert.equal(s090, 25);
  assert.ok(s150 > 41 && s150 < 42, `expected ~41.67 at 1.5, got ${s150}`);
  assert.ok(Math.abs(s180 - s179) < 0.5, `expected smooth continuity at 1.8: ${s179} vs ${s180}`);
  assert.equal(s180, 50);
  assert.equal(scoreRatioSmooth(2.6), 100);
  assert.equal(scoreRatioSmooth(4.0), 100);

  // Recovery factor bands
  assert.equal(scoreRecoveryFactor(0.9), 0);
  assert.ok(scoreRecoveryFactor(1.0) >= 1);
  assert.ok(scoreRecoveryFactor(2.0) >= 50);
  assert.equal(scoreRecoveryFactor(3.5), 100);
}

/* 6. Single-day vs multi-day consistency + startingBalance drawdown safety */
{
  const singleDay = computeEdgeScore(
    [
      trade("2026-12-10", 200, 1),
      trade("2026-12-10", 150, 2),
      trade("2026-12-10", -50, 3),
      trade("2026-12-10", 100, 4),
      trade("2026-12-10", 80, 5),
    ],
    { startingBalance: 50000 },
  );
  const consSingle = singleDay.metrics.find((m) => m.key === "consistency")!;
  assert.equal(consSingle.rawDisplay, "N/A");
  assert.equal(consSingle.score, 0);
  assert.ok(Number.isFinite(singleDay.score));

  // Starting balance protects early accounts from distorted drawdown %
  const earlyAccount = computeEdgeScore(
    [
      trade("2026-12-01", 100),
      trade("2026-12-02", -500),
      trade("2026-12-03", 700),
      trade("2026-12-04", 300),
      trade("2026-12-05", 200),
    ],
    { startingBalance: 50000 },
  );
  const dd = earlyAccount.metrics.find((m) => m.key === "maxDrawdown")!;
  // $500 drawdown on $50,100 peak equity = ~1.0%, NOT 500%
  assert.ok(dd.rawValue !== null && dd.rawValue < 1.5, `expected ~1% DD, got ${dd.rawValue}`);
  assert.ok(dd.score > 98);
}

/* 7. Weighted bounds always within [0, 100] with extreme outlier days */
{
  const wild = computeEdgeScore([
    trade("2026-12-01", 10000),
    trade("2026-12-02", -9500),
    trade("2026-12-03", 50),
    trade("2026-12-04", -40),
    trade("2026-12-05", 10),
  ]);
  assert.ok(Number.isFinite(wild.score));
  assert.ok(wild.score >= 0 && wild.score <= 100);
  for (const m of wild.metrics) {
    assert.ok(Number.isFinite(m.score) && m.score >= 0 && m.score <= 100);
  }
}

console.log("edge-score.test.ts ok");
