/* ------------------------------------------------------------------ */
/*  Math Edge — Pure, Tested Quantitative & Statistical Functions      */
/* ------------------------------------------------------------------ */

export const BOOTSTRAP_SEED = 20260615;
export const BOOTSTRAP_ITERATIONS = 10_000;
export const MC_SIMULATIONS = 2_000;

/** Deterministic Mulberry32 PRNG for reproducible bootstraps & Monte Carlo. */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mean(xs: number[]): number | null {
  if (xs.length === 0) return null;
  let sum = 0;
  for (let i = 0; i < xs.length; i++) sum += xs[i];
  return sum / xs.length;
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const sorted = xs.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function quantile(sortedAsc: number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const pos = Math.max(0, Math.min(1, q)) * (sortedAsc.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  const frac = pos - lo;
  return sortedAsc[lo] * (1 - frac) + sortedAsc[hi] * frac;
}

/** Sample variance (ddof = 1). Null when n < 2. */
export function sampleVariance(xs: number[]): number | null {
  if (xs.length < 2) return null;
  const m = mean(xs)!;
  let ss = 0;
  for (let i = 0; i < xs.length; i++) {
    const d = xs[i] - m;
    ss += d * d;
  }
  return ss / (xs.length - 1);
}

export function sampleStdDev(xs: number[]): number | null {
  const v = sampleVariance(xs);
  return v != null ? Math.sqrt(v) : null;
}

/** Sample skewness (adjusted Fisher-Pearson g1). Null when n < 3 or SD = 0. */
export function sampleSkewness(xs: number[]): number | null {
  const n = xs.length;
  if (n < 3) return null;
  const m = mean(xs)!;
  const sd = sampleStdDev(xs)!;
  if (sd <= 1e-12) return null;
  let m3 = 0;
  for (let i = 0; i < n; i++) {
    const z = (xs[i] - m) / sd;
    m3 += z * z * z;
  }
  return (n / ((n - 1) * (n - 2))) * m3;
}

/** Sample excess kurtosis (adjusted Fisher-Pearson g2). Null when n < 4 or SD = 0. */
export function sampleKurtosis(xs: number[]): number | null {
  const n = xs.length;
  if (n < 4) return null;
  const m = mean(xs)!;
  const sd = sampleStdDev(xs)!;
  if (sd <= 1e-12) return null;
  let m4 = 0;
  for (let i = 0; i < n; i++) {
    const z = (xs[i] - m) / sd;
    m4 += z * z * z * z;
  }
  const term1 = ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * m4;
  const term2 = (3 * (n - 1) * (n - 1)) / ((n - 2) * (n - 3));
  return term1 - term2;
}

export function computeCoreStats(rValues: number[]) {
  const n = rValues.length;
  const wins = rValues.filter((r) => r > 1e-9);
  const losses = rValues.filter((r) => r < -1e-9);
  const breakevens = n - wins.length - losses.length;
  const decided = wins.length + losses.length;

  const exp = mean(rValues);
  const med = median(rValues);
  const vari = sampleVariance(rValues);
  const sd = vari != null ? Math.sqrt(vari) : null;
  const se = sd != null && n > 0 ? sd / Math.sqrt(n) : null;
  const tStat = exp != null && se != null && se > 1e-12 ? exp / se : null;
  const skew = sampleSkewness(rValues);
  const kurtosis = sampleKurtosis(rValues);

  const sumWins = wins.reduce((s, r) => s + r, 0);
  const sumLossAbs = losses.reduce((s, r) => s + Math.abs(r), 0);
  const profitFactor =
    losses.length === 0 ? (wins.length > 0 ? Infinity : null) : sumLossAbs > 1e-12 ? sumWins / sumLossAbs : null;

  const avgWinR = wins.length > 0 ? sumWins / wins.length : null;
  const avgLossR = losses.length > 0 ? sumLossAbs / losses.length : null;
  const payoffRatio = avgWinR != null && avgLossR != null && avgLossR > 1e-12 ? avgWinR / avgLossR : null;
  const winRate = decided > 0 ? wins.length / decided : null;
  const breakevenWinRate =
    avgWinR != null && avgLossR != null && avgWinR + avgLossR > 1e-12
      ? avgLossR / (avgWinR + avgLossR)
      : null;

  // SQN = mean R / SD * sqrt(min(n, 100))
  const sqn =
    exp != null && sd != null && sd > 1e-12 ? (exp / sd) * Math.sqrt(Math.min(n, 100)) : null;

  // Per-trade Sharpe = mean / SD
  const sharpe = exp != null && sd != null && sd > 1e-12 ? exp / sd : null;

  // Per-trade Sortino = mean / downside SD (root mean square of negative returns)
  let sortino: number | null = null;
  if (exp != null && losses.length > 0) {
    const downSq = rValues.reduce((s, r) => (r < 0 ? s + r * r : s), 0);
    const downSd = Math.sqrt(downSq / n);
    if (downSd > 1e-12) sortino = exp / downSd;
  }

  return {
    n,
    expectancy: exp,
    median: med,
    variance: vari,
    sd,
    se,
    tStat,
    skew,
    kurtosis,
    winRate,
    breakevenWinRate,
    profitFactor,
    payoffRatio,
    sqn,
    sharpe,
    sortino,
    wins: wins.length,
    losses: losses.length,
    breakevens,
    avgWinR,
    avgLossR,
  };
}

/** 10,000 day-block bootstraps with fixed seed for expectancy 95% CI & P(E > 0). */
export function dayBlockBootstrap(
  trades: Array<{ date: string; r: number }>,
  iterations = BOOTSTRAP_ITERATIONS,
  seed = BOOTSTRAP_SEED
) {
  if (trades.length === 0) {
    return { iterations, seed, dayBlocks: 0, ciLow: null, ciHigh: null, probAboveZero: null };
  }
  const byDay = new Map<string, number[]>();
  for (const t of trades) {
    const arr = byDay.get(t.date);
    if (arr) arr.push(t.r);
    else byDay.set(t.date, [t.r]);
  }
  const blocks = Array.from(byDay.values());
  const numBlocks = blocks.length;
  const rng = createSeededRng(seed);
  const means = new Array<number>(iterations);
  let aboveZero = 0;

  for (let iter = 0; iter < iterations; iter++) {
    let sum = 0;
    let count = 0;
    for (let b = 0; b < numBlocks; b++) {
      const idx = Math.floor(rng() * numBlocks);
      const dayTrades = blocks[idx];
      for (let j = 0; j < dayTrades.length; j++) {
        sum += dayTrades[j];
        count += 1;
      }
    }
    const m = count > 0 ? sum / count : 0;
    means[iter] = m;
    if (m > 0) aboveZero += 1;
  }

  means.sort((a, b) => a - b);
  return {
    iterations,
    seed,
    dayBlocks: numBlocks,
    ciLow: quantile(means, 0.025),
    ciHigh: quantile(means, 0.975),
    probAboveZero: aboveZero / iterations,
  };
}

/** Simple percentile bootstrap 95% CI for any array of numeric values. */
export function bootstrapMeanCI(xs: number[], iterations = 2000, seed = BOOTSTRAP_SEED + 7) {
  if (xs.length === 0) return { mean: null, ciLow: null, ciHigh: null };
  const m = mean(xs)!;
  if (xs.length === 1) return { mean: m, ciLow: m, ciHigh: m };
  const rng = createSeededRng(seed);
  const n = xs.length;
  const boot = new Array<number>(iterations);
  for (let i = 0; i < iterations; i++) {
    let s = 0;
    for (let j = 0; j < n; j++) s += xs[Math.floor(rng() * n)];
    boot[i] = s / n;
  }
  boot.sort((a, b) => a - b);
  return { mean: m, ciLow: quantile(boot, 0.025), ciHigh: quantile(boot, 0.975) };
}

/** Standard normal CDF using Abramowitz & Stegun approximation. */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const p =
    d *
    t *
    (0.31938153 +
      t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - p : p;
}

/** Wilson score 95% confidence interval for a binomial proportion. */
export function wilsonInterval(wins: number, total: number, z = 1.959963984540054) {
  if (total <= 0) return { observed: null, low: null, high: null };
  const p = wins / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / denom;
  return {
    observed: p,
    low: Math.max(0, center - half),
    high: Math.min(1, center + half),
  };
}

/** Log-Gamma via Lanczos approximation for Beta posterior calculations. */
function logGamma(z: number): number {
  const g = 7;
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) x += c[i] / (z + i);
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Regularized incomplete beta I_x(a, b) via Lentz continued fraction. */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaCdf(1 - x, b, a);
  const lnBeta = logGamma(a) + logGamma(b) - logGamma(a + b);
  const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b - lnBeta) / a;
  let f = 1;
  let c = 1;
  let d = 0;
  for (let m = 0; m <= 200; m++) {
    let numerator: number;
    if (m === 0) {
      numerator = 1;
    } else if (m % 2 === 0) {
      const k = m / 2;
      numerator = (k * (b - k) * x) / ((a + 2 * k - 1) * (a + 2 * k));
    } else {
      const k = (m - 1) / 2;
      numerator = -((a + k) * (a + b + k) * x) / ((a + 2 * k) * (a + 2 * k + 1));
    }
    d = 1 + numerator * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    d = 1 / d;
    c = 1 + numerator / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    const delta = c * d;
    f *= delta;
    if (Math.abs(delta - 1) < 1e-10) break;
  }
  return Math.max(0, Math.min(1, front * (f - 1)));
}

/** Inverse Beta CDF via bisection (for 95% credible interval). */
function betaQuantile(q: number, a: number, b: number): number {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 45; i++) {
    const mid = (lo + hi) / 2;
    if (betaCdf(mid, a, b) < q) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Win rate analysis: Wilson CI, Beta(1+W, 1+L) posterior, and P(WR > L/(W+L)). */
export function computeWinRateAnalysis(
  wins: number,
  losses: number,
  avgWinR: number | null,
  avgLossR: number | null
) {
  const decided = wins + losses;
  if (decided === 0) {
    return {
      observed: null,
      wilsonLow: null,
      wilsonHigh: null,
      betaMean: null,
      betaLow: null,
      betaHigh: null,
      breakevenRate: null,
      probBeatsBreakeven: null,
    };
  }
  const wilson = wilsonInterval(wins, decided);
  const alpha = 1 + wins;
  const beta = 1 + losses;
  const betaMean = alpha / (alpha + beta);
  const betaLow = betaQuantile(0.025, alpha, beta);
  const betaHigh = betaQuantile(0.975, alpha, beta);

  // Breakeven win rate = L / (W + L)
  const breakevenRate =
    avgWinR != null && avgLossR != null && avgWinR + avgLossR > 1e-12
      ? avgLossR / (avgWinR + avgLossR)
      : null;

  const probBeatsBreakeven =
    breakevenRate != null ? 1 - betaCdf(breakevenRate, alpha, beta) : null;

  return {
    observed: wilson.observed,
    wilsonLow: wilson.low,
    wilsonHigh: wilson.high,
    betaMean,
    betaLow,
    betaHigh,
    breakevenRate,
    probBeatsBreakeven,
  };
}

/** Markov transition matrix (Win/Loss after Win/Loss) + Wald-Wolfowitz runs test. */
export function computeMarkovAndRuns(rValues: number[]) {
  const outcomes = rValues.filter((r) => Math.abs(r) > 1e-9).map((r) => (r > 0 ? 1 : 0));
  let ww = 0;
  let wl = 0;
  let lw = 0;
  let ll = 0;
  for (let i = 1; i < outcomes.length; i++) {
    const prev = outcomes[i - 1];
    const cur = outcomes[i];
    if (prev === 1 && cur === 1) ww++;
    else if (prev === 1 && cur === 0) wl++;
    else if (prev === 0 && cur === 1) lw++;
    else ll++;
  }
  const nAfterWin = ww + wl;
  const nAfterLoss = lw + ll;

  // Runs test
  let observedRuns = outcomes.length > 0 ? 1 : 0;
  for (let i = 1; i < outcomes.length; i++) {
    if (outcomes[i] !== outcomes[i - 1]) observedRuns++;
  }
  const n1 = outcomes.filter((o) => o === 1).length;
  const n0 = outcomes.length - n1;
  let expectedRuns: number | null = null;
  let zScore: number | null = null;
  let pValue: number | null = null;
  let interpretation = "Too few decided trades for runs test";

  if (n1 >= 2 && n0 >= 2) {
    const n = n1 + n0;
    expectedRuns = (2 * n1 * n0) / n + 1;
    const varianceRuns = (2 * n1 * n0 * (2 * n1 * n0 - n)) / (n * n * (n - 1));
    if (varianceRuns > 1e-12) {
      zScore = (observedRuns - expectedRuns) / Math.sqrt(varianceRuns);
      pValue = 2 * (1 - normalCdf(Math.abs(zScore)));
      if (pValue < 0.05) {
        interpretation =
          zScore < 0
            ? "Outcomes cluster in streaks (hot/cold runs) more than chance"
            : "Outcomes alternate more than chance";
      } else {
        interpretation = "No significant streak clustering — outcomes look independent";
      }
    }
  }

  return {
    markov: {
      afterWin: {
        winPct: nAfterWin > 0 ? ww / nAfterWin : null,
        lossPct: nAfterWin > 0 ? wl / nAfterWin : null,
        n: nAfterWin,
      },
      afterLoss: {
        winPct: nAfterLoss > 0 ? lw / nAfterLoss : null,
        lossPct: nAfterLoss > 0 ? ll / nAfterLoss : null,
        n: nAfterLoss,
      },
    },
    runsTest: {
      observedRuns,
      expectedRuns,
      zScore,
      pValue,
      interpretation,
    },
  };
}

/** Benjamini-Hochberg FDR adjustment for an array of p-values (nulls preserved). */
export function benjaminiHochberg(pValues: Array<number | null>): Array<number | null> {
  const indexed = pValues
    .map((p, idx) => ({ p, idx }))
    .filter((x): x is { p: number; idx: number } => x.p != null && Number.isFinite(x.p));
  const m = indexed.length;
  const out = new Array<number | null>(pValues.length).fill(null);
  if (m === 0) return out;
  indexed.sort((a, b) => a.p - b.p);
  let minSoFar = 1;
  for (let i = m - 1; i >= 0; i--) {
    const rank = i + 1;
    const rawQ = (indexed[i].p * m) / rank;
    minSoFar = Math.min(minSoFar, rawQ);
    out[indexed[i].idx] = Math.min(1, minSoFar);
  }
  return out;
}

/** Empirical drawdown & losing-streak stats + Monte Carlo fan & Risk of Ruin + Quarter/Half Kelly. */
export function computeRiskAndMonteCarlo(
  rValues: number[],
  opts: {
    firmDrawdownR: number | null;
    trailing: boolean;
    cautiousEdgeR: number | null;
    avgWinR: number | null;
    avgLossR: number | null;
    wilsonLowWR: number | null;
  }
) {
  const n = rValues.length;
  if (n === 0) {
    return {
      maxDrawdownR: null,
      drawdownPercentilesR: null,
      maxLosingStreak: 0,
      streakPercentiles: null,
      riskOfRuin: null,
      monteCarloFan: [],
      quarterKelly: null,
      halfKelly: null,
    };
  }

  // Empirical max drawdown (in R) & max losing streak
  let eq = 0;
  let peak = 0;
  let maxDd = 0;
  let curStreak = 0;
  let maxStreak = 0;
  for (const r of rValues) {
    eq += r;
    if (eq > peak) peak = eq;
    const dd = peak - eq;
    if (dd > maxDd) maxDd = dd;
    if (r < -1e-9) {
      curStreak += 1;
      if (curStreak > maxStreak) maxStreak = curStreak;
    } else if (r > 1e-9) {
      curStreak = 0;
    }
  }

  // Monte Carlo (fixed seed) across horizon = max(n, 50) capped at 100 trades
  const horizon = Math.min(100, Math.max(n, 50));
  const rng = createSeededRng(BOOTSTRAP_SEED + 101);
  const simMaxDds = new Array<number>(MC_SIMULATIONS);
  const simMaxStreaks = new Array<number>(MC_SIMULATIONS);
  const stepPaths: number[][] = Array.from({ length: horizon + 1 }, () => new Array<number>(MC_SIMULATIONS));
  const ruinLimit = opts.firmDrawdownR != null && opts.firmDrawdownR > 0 ? opts.firmDrawdownR : null;
  let ruined = 0;

  for (let s = 0; s < MC_SIMULATIONS; s++) {
    let e = 0;
    let pk = 0;
    let mdd = 0;
    let streak = 0;
    let mStreak = 0;
    let hitRuin = false;
    stepPaths[0][s] = 0;

    for (let step = 1; step <= horizon; step++) {
      const r = rValues[Math.floor(rng() * n)];
      e += r;
      if (e > pk) pk = e;
      const dd = opts.trailing ? pk - e : Math.max(0, -e);
      if (pk - e > mdd) mdd = pk - e;
      if (ruinLimit != null && dd >= ruinLimit) hitRuin = true;

      if (r < -1e-9) {
        streak += 1;
        if (streak > mStreak) mStreak = streak;
      } else if (r > 1e-9) {
        streak = 0;
      }
      stepPaths[step][s] = e;
    }
    simMaxDds[s] = mdd;
    simMaxStreaks[s] = mStreak;
    if (hitRuin) ruined += 1;
  }

  simMaxDds.sort((a, b) => a - b);
  simMaxStreaks.sort((a, b) => a - b);

  // Sample up to 26 points along the fan for smooth charting
  const fan: Array<{ tradeIdx: number; p5: number; p25: number; p50: number; p75: number; p95: number }> = [];
  const stride = Math.max(1, Math.floor(horizon / 25));
  for (let step = 0; step <= horizon; step += stride) {
    const col = stepPaths[step].slice().sort((a, b) => a - b);
    fan.push({
      tradeIdx: step,
      p5: quantile(col, 0.05),
      p25: quantile(col, 0.25),
      p50: quantile(col, 0.5),
      p75: quantile(col, 0.75),
      p95: quantile(col, 0.95),
    });
  }
  if (fan[fan.length - 1]?.tradeIdx !== horizon) {
    const col = stepPaths[horizon].slice().sort((a, b) => a - b);
    fan.push({
      tradeIdx: horizon,
      p5: quantile(col, 0.05),
      p25: quantile(col, 0.25),
      p50: quantile(col, 0.5),
      p75: quantile(col, 0.75),
      p95: quantile(col, 0.95),
    });
  }

  // Kelly from cautious estimate (zero if not positive)
  let fullKelly = 0;
  if (
    opts.cautiousEdgeR != null &&
    opts.cautiousEdgeR > 0 &&
    opts.avgWinR != null &&
    opts.avgLossR != null &&
    opts.avgWinR > 1e-9 &&
    opts.avgLossR > 1e-9 &&
    opts.wilsonLowWR != null
  ) {
    const b = opts.avgWinR / opts.avgLossR;
    const p = opts.wilsonLowWR;
    const q = 1 - p;
    const rawK = (p * b - q) / b;
    fullKelly = Math.max(0, Math.min(0.5, rawK));
  }

  return {
    maxDrawdownR: maxDd,
    drawdownPercentilesR: {
      p50: quantile(simMaxDds, 0.5),
      p75: quantile(simMaxDds, 0.75),
      p95: quantile(simMaxDds, 0.95),
    },
    maxLosingStreak: maxStreak,
    streakPercentiles: {
      p50: Math.round(quantile(simMaxStreaks, 0.5)),
      p75: Math.round(quantile(simMaxStreaks, 0.75)),
      p95: Math.round(quantile(simMaxStreaks, 0.95)),
    },
    riskOfRuin: ruinLimit != null ? ruined / MC_SIMULATIONS : null,
    monteCarloFan: fan,
    quarterKelly: fullKelly * 0.25,
    halfKelly: fullKelly * 0.5,
  };
}

/** Robustness: rolling 30, first 70% vs last 30%, without top 5%, trades still needed. */
export function computeRobustness(trades: Array<{ date: string; r: number }>) {
  const n = trades.length;
  const rValues = trades.map((t) => t.r);

  // Rolling 30
  const rolling30: Array<{ index: number; date: string; expectancy: number }> = [];
  if (n >= 30) {
    let winSum = 0;
    for (let i = 0; i < n; i++) {
      winSum += rValues[i];
      if (i >= 30) winSum -= rValues[i - 30];
      if (i >= 29) {
        rolling30.push({ index: i + 1, date: trades[i].date, expectancy: winSum / 30 });
      }
    }
  }

  // First 70% vs last 30%
  const splitIdx = Math.floor(n * 0.7);
  const first70 = rValues.slice(0, splitIdx);
  const last30 = rValues.slice(splitIdx);

  // Without best 5%
  const removeCount = n >= 2 ? Math.max(1, Math.ceil(n * 0.05)) : 0;
  const sortedAsc = rValues.slice().sort((a, b) => a - b);
  const trimmed = removeCount > 0 ? sortedAsc.slice(0, n - removeCount) : sortedAsc;

  // Trades still needed for 95% confidence (t > 1.96 => n >= (1.96 * sd / mean)^2)
  const exp = mean(rValues);
  const sd = sampleStdDev(rValues);
  let tradesStillNeeded: number | null = null;
  if (exp != null && sd != null && exp > 1e-6) {
    const targetN = Math.ceil(Math.pow((1.959964 * sd) / exp, 2));
    tradesStillNeeded = Math.max(0, targetN - n);
  }

  return {
    rolling30,
    first70Expectancy: mean(first70),
    last30Expectancy: mean(last30),
    first70Count: first70.length,
    last30Count: last30.length,
    withoutTop5Expectancy: mean(trimmed),
    withoutTop5Removed: removeCount,
    tradesStillNeeded,
  };
}

/** Histogram bins + normal curve overlay for the bell-curve of R. */
export function buildRDistribution(rValues: number[]) {
  if (rValues.length === 0) return { histogram: [], rValues: [] };
  const m = mean(rValues)!;
  const sd = sampleStdDev(rValues) ?? 0;
  const minR = Math.min(...rValues, -1);
  const maxR = Math.max(...rValues, 1);
  const binCount = Math.min(18, Math.max(7, Math.round(Math.sqrt(rValues.length) * 1.5)));
  const span = Math.max(0.5, maxR - minR);
  const binWidth = span / binCount;

  const counts = new Array<number>(binCount).fill(0);
  for (const r of rValues) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((r - minR) / binWidth)));
    counts[idx] += 1;
  }

  const histogram = counts.map((count, i) => {
    const binCenter = minR + (i + 0.5) * binWidth;
    const normalDensity =
      sd > 1e-9
        ? (rValues.length * binWidth * Math.exp(-0.5 * Math.pow((binCenter - m) / sd, 2))) /
          (sd * Math.sqrt(2 * Math.PI))
        : 0;
    return { binCenter, count, normalDensity };
  });

  return { histogram, rValues };
}
