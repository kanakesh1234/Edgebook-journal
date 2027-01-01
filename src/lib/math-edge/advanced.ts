/* ------------------------------------------------------------------ */
/*  Math Edge — Advanced Quantitative Methods (Paper-Verified)         */
/*  See docs/math-edge-methods.md for full formulas & paper citations. */
/* ------------------------------------------------------------------ */

import {
  BOOTSTRAP_ITERATIONS,
  BOOTSTRAP_SEED,
  createSeededRng,
  mean,
  normalCdf,
  quantile,
  sampleKurtosis,
  sampleSkewness,
  sampleStdDev,
  sampleVariance,
} from "./stats";

const EPS = 1e-10;
const EULER_MASCHERONI = 0.5772156649015329;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** Inverse standard normal CDF (Acklam's rational approximation, <1.15e-9 error). */
export function normalInv(p: number): number {
  const clamped = clamp(p, 1e-12, 1 - 1e-12);
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0,
    3.754408661907416e0,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;

  if (clamped < pLow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (clamped <= pHigh) {
    const q = clamped - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - clamped));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

/** Log-Gamma via Lanczos approximation. */
function logGamma(z: number): number {
  const c = [
    0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  z -= 1;
  let x = c[0];
  for (let i = 1; i < 9; i++) x += c[i] / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

/** Student-t log PDF for BOCPD predictive likelihood. */
function studentTLogPdf(x: number, df: number, loc: number, scale: number): number {
  const s = Math.max(scale, 1e-6);
  const z = (x - loc) / s;
  return (
    logGamma((df + 1) / 2) -
    logGamma(df / 2) -
    0.5 * Math.log(df * Math.PI) -
    Math.log(s) -
    ((df + 1) / 2) * Math.log(1 + (z * z) / df)
  );
}

/* ================================================================== */
/*  1. PSR, DSR, & MinTRL (Bailey & López de Prado, 2012 / 2014)      */
/* ================================================================== */

export interface SharpeInferenceResult {
  sharpe: number | null;
  psr: number | null;
  dsr: number | null;
  sr0Benchmark: number | null;
  trialsCounted: number;
  minTrackRecordLength: number | null;
  tradesStillNeeded: number | null;
}

/**
 * Probabilistic Sharpe Ratio (PSR), Deflated Sharpe Ratio (DSR), and
 * Minimum Track Record Length (MinTRL) per Bailey & López de Prado (2012, 2014).
 *
 * Non-normal Sharpe variance factor:
 *   v = 1 - gamma3 * SR + ((gamma4 - 1) / 4) * SR^2
 * where gamma4 = excessKurtosis + 3 (raw kurtosis; 3 for Normal => (3-1)/4 = 0.5).
 */
export function computeSharpeInference(
  rValues: number[],
  opts: {
    trialsCounted?: number;
    trialSharpes?: number[];
    confidenceLevel?: number;
  } = {},
): SharpeInferenceResult {
  const n = rValues.length;
  const trialsCounted = Math.max(1, Math.round(opts.trialsCounted ?? 1));
  const alpha = opts.confidenceLevel ?? 0.95;

  if (n < 5) {
    return {
      sharpe: null,
      psr: null,
      dsr: null,
      sr0Benchmark: null,
      trialsCounted,
      minTrackRecordLength: null,
      tradesStillNeeded: null,
    };
  }

  const m = mean(rValues)!;
  const sd = sampleStdDev(rValues);
  if (sd == null || sd <= EPS) {
    return {
      sharpe: null,
      psr: null,
      dsr: null,
      sr0Benchmark: null,
      trialsCounted,
      minTrackRecordLength: null,
      tradesStillNeeded: null,
    };
  }

  const sr = m / sd;
  const skew = sampleSkewness(rValues) ?? 0;
  const rawKurt = (sampleKurtosis(rValues) ?? 0) + 3;
  const nonNormFactor = Math.max(0.05, 1 - skew * sr + ((rawKurt - 1) / 4) * sr * sr);
  const srSe = Math.sqrt(nonNormFactor / (n - 1));

  const psrRaw = normalCdf(sr / srSe);

  // Expected maximum Sharpe ratio under H0 across N independent trials (B&LdP 2014 Eq. 8)
  let sr0 = 0;
  if (trialsCounted > 1) {
    const validTrialSharpes = (opts.trialSharpes ?? []).filter((x) => Number.isFinite(x));
    const crossVar = validTrialSharpes.length >= 2 ? (sampleVariance(validTrialSharpes) ?? 0) : 0;
    // Floor cross-sectional variance at null sampling variance 1/(n-1) so DSR never under-deflates
    const srVar = Math.max(crossVar, 1 / Math.max(1, n - 1));
    const z1 = normalInv(1 - 1 / trialsCounted);
    const z2 = normalInv(1 - 1 / (trialsCounted * Math.E));
    sr0 = Math.sqrt(srVar) * ((1 - EULER_MASCHERONI) * z1 + EULER_MASCHERONI * z2);
  }

  const dsrRaw = normalCdf((sr - sr0) / srSe);

  // Minimum Track Record Length against SR* = sr0 at confidenceLevel (default 95%)
  const zAlpha = normalInv(alpha);
  let minTrackRecordLength: number | null = null;
  let tradesStillNeeded: number | null = null;
  if (sr > sr0 + 1e-6) {
    const rawMinTrl = 1 + nonNormFactor * Math.pow(zAlpha / (sr - sr0), 2);
    minTrackRecordLength = Math.ceil(rawMinTrl);
    tradesStillNeeded = Math.max(0, minTrackRecordLength - n);
  }

  return {
    sharpe: sr,
    psr: clamp(psrRaw, 1e-6, 1 - 1e-6),
    dsr: clamp(dsrRaw, 1e-6, 1 - 1e-6),
    sr0Benchmark: sr0,
    trialsCounted,
    minTrackRecordLength,
    tradesStillNeeded,
  };
}

/* ================================================================== */
/*  2. Probability of Backtest Overfitting (CSCV — Bailey et al. 2017)*/
/* ================================================================== */

export interface PboResult {
  pbo: number | null;
  splitsEvaluated: number;
  rulesCompared: number;
  medianLogit: number | null;
}

function generateCombinations(n: number, k: number): number[][] {
  const result: number[][] = [];
  const current: number[] = [];
  function backtrack(start: number) {
    if (current.length === k) {
      result.push(current.slice());
      return;
    }
    for (let i = start; i <= n - (k - current.length); i++) {
      current.push(i);
      backtrack(i + 1);
      current.pop();
    }
  }
  backtrack(0);
  return result;
}

/**
 * Combinatorially Symmetric Cross-Validation (CSCV) Probability of Backtest Overfitting
 * per Bailey, Borwein, López de Prado, Zhu (2017).
 *
 * matrix[t][r] = performance of candidate rule r at time period/block t.
 * Returns PBO = P(OOS rank of IS-optimal rule <= median).
 */
export function computePBO(matrix: number[][], numSubBlocks = 8): PboResult {
  const T = matrix.length;
  const N = T > 0 ? matrix[0].length : 0;
  if (N < 2 || T < 8) {
    return { pbo: null, splitsEvaluated: 0, rulesCompared: N, medianLogit: null };
  }

  // Choose largest even S <= numSubBlocks such that each block has >= 2 rows
  let S = Math.min(numSubBlocks, Math.floor(T / 2));
  if (S % 2 === 1) S -= 1;
  if (S < 4) {
    return { pbo: null, splitsEvaluated: 0, rulesCompared: N, medianLogit: null };
  }

  // Partition rows evenly into S contiguous blocks and precompute per-block sums & counts
  const blockSize = Math.floor(T / S);
  const blockSums: number[][] = Array.from({ length: S }, () => new Array<number>(N).fill(0));
  const blockCounts: number[][] = Array.from({ length: S }, () => new Array<number>(N).fill(0));

  for (let b = 0; b < S; b++) {
    const start = b * blockSize;
    const end = b === S - 1 ? T : (b + 1) * blockSize;
    for (let t = start; t < end; t++) {
      for (let r = 0; r < N; r++) {
        const val = matrix[t][r];
        if (Number.isFinite(val)) {
          blockSums[b][r] += val;
          blockCounts[b][r] += 1;
        }
      }
    }
  }

  const combos = generateCombinations(S, S / 2);
  const logits: number[] = [];
  let overfitCount = 0;

  for (const isBlocks of combos) {
    const isSet = new Set(isBlocks);
    const isPerf = new Array<number>(N);
    const oosPerf = new Array<number>(N);

    for (let r = 0; r < N; r++) {
      let isSum = 0;
      let isCnt = 0;
      let oosSum = 0;
      let oosCnt = 0;
      for (let b = 0; b < S; b++) {
        if (isSet.has(b)) {
          isSum += blockSums[b][r];
          isCnt += blockCounts[b][r];
        } else {
          oosSum += blockSums[b][r];
          oosCnt += blockCounts[b][r];
        }
      }
      isPerf[r] = isCnt > 0 ? isSum / isCnt : -Infinity;
      oosPerf[r] = oosCnt > 0 ? oosSum / oosCnt : -Infinity;
    }

    // Best rule in-sample
    let bestIdx = 0;
    for (let r = 1; r < N; r++) {
      if (isPerf[r] > isPerf[bestIdx]) bestIdx = r;
    }

    // Relative rank of bestIdx in OOS (1 = worst, N = best), using average rank on ties
    const target = oosPerf[bestIdx];
    let strictlyLess = 0;
    let equal = 0;
    for (let r = 0; r < N; r++) {
      if (oosPerf[r] < target - EPS) strictlyLess += 1;
      else if (Math.abs(oosPerf[r] - target) <= EPS) equal += 1;
    }
    const rank = strictlyLess + (equal + 1) / 2;
    const wBar = clamp(rank / (N + 1), 1e-6, 1 - 1e-6);
    const logit = Math.log(wBar / (1 - wBar));
    logits.push(logit);
    if (logit <= 0) overfitCount += 1;
  }

  logits.sort((a, b) => a - b);
  return {
    pbo: overfitCount / combos.length,
    splitsEvaluated: combos.length,
    rulesCompared: N,
    medianLogit: quantile(logits, 0.5),
  };
}

/* ================================================================== */
/*  3. Stationary Bootstrap (Politis & Romano, 1994)                  */
/* ================================================================== */

export interface StationaryBootstrapResult {
  iterations: number;
  seed: number;
  meanBlockLength: number;
  ciLow: number | null;
  ciHigh: number | null;
  probAboveZero: number | null;
}

/** Estimate lag-1 autocorrelation for adaptive mean block length. */
function lag1Autocorr(xs: number[]): number {
  const n = xs.length;
  if (n < 4) return 0;
  const m = mean(xs)!;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const d = xs[i] - m;
    den += d * d;
    if (i > 0) num += d * (xs[i - 1] - m);
  }
  return den > EPS ? clamp(num / den, -0.95, 0.95) : 0;
}

/**
 * Politis & Romano (1994) Stationary Bootstrap:
 * Circular blocks with Geometrically distributed length (mean block length b = 1/p).
 * Preserves serial dependence while keeping resampled series strictly stationary.
 */
export function stationaryBootstrap(
  rValues: number[],
  opts: {
    iterations?: number;
    seed?: number;
    meanBlockLength?: number;
  } = {},
): StationaryBootstrapResult {
  const n = rValues.length;
  const iterations = opts.iterations ?? BOOTSTRAP_ITERATIONS;
  const seed = opts.seed ?? BOOTSTRAP_SEED + 31;

  if (n === 0) {
    return { iterations, seed, meanBlockLength: 0, ciLow: null, ciHigh: null, probAboveZero: null };
  }
  if (n === 1) {
    return {
      iterations,
      seed,
      meanBlockLength: 1,
      ciLow: rValues[0],
      ciHigh: rValues[0],
      probAboveZero: rValues[0] > 0 ? 0.999 : 0.001,
    };
  }

  const rho1 = Math.abs(lag1Autocorr(rValues));
  const autoB = clamp(Math.round(1 + 2 * rho1 * Math.cbrt(n)), 2, Math.max(2, Math.floor(Math.sqrt(n))));
  const meanBlockLength = opts.meanBlockLength ?? autoB;
  const pNewBlock = 1 / Math.max(1, meanBlockLength);

  const rng = createSeededRng(seed);
  const means = new Array<number>(iterations);
  let aboveZero = 0;

  for (let iter = 0; iter < iterations; iter++) {
    let idx = Math.floor(rng() * n);
    let sum = 0;
    for (let step = 0; step < n; step++) {
      sum += rValues[idx];
      if (rng() < pNewBlock) {
        idx = Math.floor(rng() * n);
      } else {
        idx = (idx + 1) % n;
      }
    }
    const m = sum / n;
    means[iter] = m;
    if (m > 0) aboveZero += 1;
  }

  means.sort((a, b) => a - b);
  // Continuity-adjusted probability (never 0.0 or 1.0 exactly)
  const probAboveZero = (aboveZero + 0.5) / (iterations + 1);

  return {
    iterations,
    seed,
    meanBlockLength,
    ciLow: quantile(means, 0.025),
    ciHigh: quantile(means, 0.975),
    probAboveZero,
  };
}

/* ================================================================== */
/*  4. Anytime-Valid Betting CS & E-Value (Waudby-Smith & Ramdas 2024)*/
/* ================================================================== */

export const ANYTIME_R_MIN = -3.0;
export const ANYTIME_R_MAX = 10.0;

export interface AnytimeValidResult {
  alpha: number;
  rBounds: { min: number; max: number };
  clippedCount: number;
  /** E-value for H0: E[R] <= 0. Valid at any stopping time; E >= 1/alpha rejects H0. */
  eValue: number;
  /** Running maximum e-value up to n (Ville's inequality applies to max_t E_t). */
  maxEValue: number;
  /** Anytime-valid (1 - alpha) lower confidence bound in R. Edge is real iff > 0. */
  lowerBoundR: number | null;
  edgeIsReal: boolean;
}

/**
 * Predictable Online Newton Step (ONS) betting wealth process for H0: E[X] <= m
 * on bounded X_t in [0, 1], per Waudby-Smith & Ramdas (2024, Section 4) &
 * Cutkosky-Orabona (2018).
 *
 * Strictly predictable lambda_t in [0, c / m] guarantees E[K_t(m) | F_{t-1}] <= K_{t-1}(m)
 * under H0, so by Ville's inequality P_H0(exists t: K_t(m) >= 1/alpha) <= alpha.
 */
function onsBettingMaxWealth(xs: number[], m: number, c = 0.75): { finalWealth: number; maxWealth: number } {
  const maxLam = m > 1e-6 ? c / m : 0;
  let lam = 0;
  let A = 1;
  let logW = 0;
  let maxLogW = 0;
  const stepScale = 2 / (2 - Math.log(3));

  for (let i = 0; i < xs.length; i++) {
    const diff = xs[i] - m;
    const factor = 1 + lam * diff;
    if (factor <= 1e-12) {
      logW = -1e9;
      break;
    }
    logW += Math.log(factor);
    if (logW > maxLogW) maxLogW = logW;

    // Predictable update for step i+1 using only data up to i
    const g = diff / factor;
    A += g * g;
    lam = clamp(lam + (stepScale * g) / A, 0, maxLam);
  }

  return {
    finalWealth: Math.exp(clamp(logW, -700, 700)),
    maxWealth: Math.exp(clamp(maxLogW, -700, 700)),
  };
}

export function computeAnytimeValidBetting(
  rValues: number[],
  opts: { alpha?: number; rMin?: number; rMax?: number } = {},
): AnytimeValidResult {
  const alpha = opts.alpha ?? 0.05;
  const rMin = opts.rMin ?? ANYTIME_R_MIN;
  const rMax = opts.rMax ?? ANYTIME_R_MAX;
  const span = rMax - rMin;

  if (rValues.length === 0 || span <= EPS) {
    return {
      alpha,
      rBounds: { min: rMin, max: rMax },
      clippedCount: 0,
      eValue: 1,
      maxEValue: 1,
      lowerBoundR: null,
      edgeIsReal: false,
    };
  }

  let clippedCount = 0;
  const xs = rValues.map((r) => {
    if (r < rMin || r > rMax) clippedCount += 1;
    return clamp((r - rMin) / span, 0, 1);
  });

  const m0 = clamp((0 - rMin) / span, 1e-6, 1 - 1e-6);
  const threshold = 1 / alpha;
  const nullRun = onsBettingMaxWealth(xs, m0);

  // Compute anytime-valid lower bound L_t = sup { m in [0, 1] : max_{s<=t} K_s(m) >= 1/alpha }
  // Equivalently, smallest m where H0: mu <= m is NOT rejected.
  let lo = 0;
  let hi = clamp(mean(xs) ?? 0.5, 0, 1);
  // Check if even m = 0.001 is rejected; if not, lower bound is rMin
  if (onsBettingMaxWealth(xs, Math.max(1e-4, lo)).maxWealth < threshold) {
    return {
      alpha,
      rBounds: { min: rMin, max: rMax },
      clippedCount,
      eValue: nullRun.finalWealth,
      maxEValue: nullRun.maxWealth,
      lowerBoundR: rMin,
      edgeIsReal: false,
    };
  }

  for (let iter = 0; iter < 36; iter++) {
    const mid = (lo + hi) / 2;
    const { maxWealth } = onsBettingMaxWealth(xs, mid);
    if (maxWealth >= threshold) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const lowerBoundR = rMin + lo * span;
  const edgeIsReal = lowerBoundR > 0 && nullRun.maxWealth >= threshold;

  return {
    alpha,
    rBounds: { min: rMin, max: rMax },
    clippedCount,
    eValue: nullRun.finalWealth,
    maxEValue: nullRun.maxWealth,
    lowerBoundR,
    edgeIsReal,
  };
}

/* ================================================================== */
/*  5. Bayesian Hierarchical Shrinkage (Setups + Portfolio Posterior) */
/* ================================================================== */

export interface PortfolioPosteriorResult {
  posteriorMeanR: number | null;
  posteriorSdR: number | null;
  posteriorLower95R: number | null;
  posteriorUpper95R: number | null;
}

/**
 * Conservative Bayesian Normal-Normal posterior for overall portfolio expectancy
 * with weakly informative prior mu ~ N(0, 1^2) (centered at zero edge).
 */
export function computePortfolioPosteriorExpectancy(rValues: number[]): PortfolioPosteriorResult {
  const n = rValues.length;
  if (n < 2) {
    return {
      posteriorMeanR: null,
      posteriorSdR: null,
      posteriorLower95R: null,
      posteriorUpper95R: null,
    };
  }
  const m = mean(rValues)!;
  const v = sampleVariance(rValues);
  if (v == null || v <= EPS) {
    return {
      posteriorMeanR: m,
      posteriorSdR: 0,
      posteriorLower95R: m,
      posteriorUpper95R: m,
    };
  }
  const priorVar = 1.0; // N(0, 1^2) skepticism prior
  const likPrec = n / v;
  const priorPrec = 1 / priorVar;
  const postVar = 1 / (priorPrec + likPrec);
  const postMean = postVar * (likPrec * m);
  const postSd = Math.sqrt(postVar);
  const z95 = 1.6448536269514722; // one-sided 95% lower bound
  return {
    posteriorMeanR: postMean,
    posteriorSdR: postSd,
    posteriorLower95R: postMean - z95 * postSd,
    posteriorUpper95R: postMean + z95 * postSd,
  };
}

export interface HierarchicalSetupCell {
  setup: string;
  timeBucket: string;
  side: "long" | "short";
  n: number;
  rawExpectancy: number;
  shrunkExpectancy: number;
  posteriorSd: number;
  posteriorLower95: number;
  winRate: number;
  pValue: number | null;
  qValue: number | null;
  /** True ONLY when n >= 20 AND posteriorLower95 > 0 AND FDR q < 0.05. */
  significant: boolean;
  /** True when n < 20 (faded tile, no star). */
  lowSample: boolean;
}

/**
 * Bayesian Hierarchical Normal-Normal shrinkage for Setup × Time × Side cells.
 * Estimates between-cell variance tau^2 via DerSimonian-Laird method of moments,
 * computes exact posterior mean & 95% lower bound, and strictly enforces n >= 20
 * before any cell can be marked significant or starred.
 */
export function computeHierarchicalSetupShrinkage(
  cells: Array<{ setup: string; timeBucket: string; side: "long" | "short"; rs: number[] }>,
  globalMean: number | null,
  globalVar: number | null,
  benjaminiHochbergFn: (pVals: Array<number | null>) => Array<number | null>,
): HierarchicalSetupCell[] {
  if (cells.length === 0 || globalMean == null) return [];
  const sigma2 = Math.max(0.25, globalVar ?? 1.0);

  // Estimate between-cell variance tau^2 via DerSimonian-Laird
  let sumW = 0;
  let sumW2 = 0;
  let qStat = 0;
  for (const c of cells) {
    const w = c.rs.length / sigma2;
    const m = mean(c.rs)!;
    sumW += w;
    sumW2 += w * w;
    qStat += w * Math.pow(m - globalMean, 2);
  }
  const denom = sumW - sumW2 / Math.max(sumW, EPS);
  const rawTau2 = cells.length > 1 && denom > EPS ? (qStat - (cells.length - 1)) / denom : 0.09;
  const tau2 = clamp(rawTau2, 0.04, 1.5);
  const z95 = 1.6448536269514722;

  const preliminary = cells.map((c) => {
    const n = c.rs.length;
    const rawExp = mean(c.rs)!;
    const cellVar = sigma2 / n;
    const shrinkWeight = cellVar / (cellVar + tau2);
    const shrunkExp = (1 - shrinkWeight) * rawExp + shrinkWeight * globalMean;
    const postVar = 1 / (1 / tau2 + n / sigma2);
    const postSd = Math.sqrt(postVar);
    const postLower = shrunkExp - z95 * postSd;

    const decided = c.rs.filter((r) => Math.abs(r) > 1e-8);
    const winRate = decided.length > 0 ? decided.filter((r) => r > 1e-8).length / decided.length : 0;

    // Never compute significance on small samples (< 20 trades)
    let pValue: number | null = null;
    if (n >= 20) {
      const sd = sampleStdDev(c.rs);
      if (sd != null && sd > EPS) {
        const z = rawExp / (sd / Math.sqrt(n));
        pValue = 2 * (1 - normalCdf(Math.abs(z)));
      }
    }

    return {
      setup: c.setup,
      timeBucket: c.timeBucket,
      side: c.side,
      n,
      rawExpectancy: rawExp,
      shrunkExpectancy: shrunkExp,
      posteriorSd: postSd,
      posteriorLower95: postLower,
      winRate,
      pValue,
      lowSample: n < 20,
    };
  });

  const qValues = benjaminiHochbergFn(preliminary.map((r) => r.pValue));
  return preliminary
    .map((r, i) => {
      const q = qValues[i];
      return {
        ...r,
        qValue: q,
        significant: r.n >= 20 && r.posteriorLower95 > 0 && q != null && q < 0.05,
      };
    })
    .sort((a, b) => b.shrunkExpectancy - a.shrunkExpectancy);
}

/* ================================================================== */
/*  6. Bayesian Online Changepoint Detection (Adams & MacKay, 2007)   */
/* ================================================================== */

export interface ChangepointResult {
  hazardRate: number;
  recentChangepointProb: number;
  decayProb: number;
  stabilityScore: number; // 1 - decayProb in [0, 1]
  edgeDecayDetected: boolean;
  mostLikelyRunLength: number;
  preMeanR: number | null;
  postMeanR: number | null;
}

/**
 * Exact conjugate Normal-Inverse-Gamma (NIG) Student-t predictive BOCPD
 * per Adams & MacKay (2007) for detecting edge decay / regime shifts.
 */
export function detectChangepointBOCPD(
  rValues: number[],
  opts: { expectedRunLength?: number } = {},
): ChangepointResult {
  const n = rValues.length;
  const expectedRunLength = opts.expectedRunLength ?? 45;
  const H = 1 / Math.max(5, expectedRunLength);

  if (n < 12) {
    return {
      hazardRate: H,
      recentChangepointProb: 0,
      decayProb: 0,
      stabilityScore: 1,
      edgeDecayDetected: false,
      mostLikelyRunLength: n,
      preMeanR: mean(rValues),
      postMeanR: null,
    };
  }

  // Weakly informative NIG prior anchored at sample scale
  const sampleVar = Math.max(0.25, sampleVariance(rValues) ?? 1.0);
  const mu0 = 0;
  const kappa0 = 1.0;
  const alpha0 = 2.0;
  const beta0 = sampleVar;

  // Sufficient stats indexed by run length r = 0..t
  let mu = [mu0];
  let kappa = [kappa0];
  let alpha = [alpha0];
  let beta = [beta0];
  let runProbs = [1.0];

  for (let t = 0; t < n; t++) {
    const x = rValues[t];
    const len = runProbs.length;
    const logPred = new Array<number>(len);
    let maxLogPred = -Infinity;

    for (let r = 0; r < len; r++) {
      const df = 2 * alpha[r];
      const scale = Math.sqrt((beta[r] * (kappa[r] + 1)) / (alpha[r] * kappa[r]));
      const lp = studentTLogPdf(x, df, mu[r], scale);
      logPred[r] = lp;
      if (lp > maxLogPred) maxLogPred = lp;
    }

    // Shift by maxLogPred for numerical stability
    const nextProbs = new Array<number>(len + 1).fill(0);
    let cpMass = 0;
    for (let r = 0; r < len; r++) {
      const pred = Math.exp(logPred[r] - maxLogPred);
      const joint = runProbs[r] * pred;
      nextProbs[r + 1] = joint * (1 - H);
      cpMass += joint * H;
    }
    nextProbs[0] = cpMass;

    // Normalize
    let total = 0;
    for (let r = 0; r <= len; r++) total += nextProbs[r];
    if (total > 0) {
      for (let r = 0; r <= len; r++) nextProbs[r] /= total;
    } else {
      nextProbs[0] = 1;
    }

    // Update NIG parameters for each run length
    const nextMu = new Array<number>(len + 1);
    const nextKappa = new Array<number>(len + 1);
    const nextAlpha = new Array<number>(len + 1);
    const nextBeta = new Array<number>(len + 1);

    nextMu[0] = mu0;
    nextKappa[0] = kappa0;
    nextAlpha[0] = alpha0;
    nextBeta[0] = beta0;

    for (let r = 0; r < len; r++) {
      const kOld = kappa[r];
      const mOld = mu[r];
      const kNew = kOld + 1;
      const mNew = (kOld * mOld + x) / kNew;
      const aNew = alpha[r] + 0.5;
      const bNew = beta[r] + (kOld * Math.pow(x - mOld, 2)) / (2 * kNew);
      nextMu[r + 1] = mNew;
      nextKappa[r + 1] = kNew;
      nextAlpha[r + 1] = aNew;
      nextBeta[r + 1] = bNew;
    }

    mu = nextMu;
    kappa = nextKappa;
    alpha = nextAlpha;
    beta = nextBeta;
    runProbs = nextProbs;
  }

  // Find most likely current run length
  let mapRun = 0;
  for (let r = 1; r < runProbs.length; r++) {
    if (runProbs[r] > runProbs[mapRun]) mapRun = r;
  }

  // Posterior mass on a changepoint occurring in the recent window (last 35% of trades, at least 5)
  const recentWindow = Math.max(5, Math.min(Math.floor(n * 0.45), n - 5));
  let recentCpProb = 0;
  for (let r = 0; r <= recentWindow && r < runProbs.length; r++) {
    recentCpProb += runProbs[r];
  }

  // Compare pre- vs post-window means to distinguish negative edge decay from positive improvement
  const split = Math.max(5, n - Math.max(5, Math.min(mapRun > 2 && mapRun < n - 4 ? mapRun : Math.floor(n * 0.3), n - 5)));
  const preMeanR = mean(rValues.slice(0, split));
  const postMeanR = mean(rValues.slice(split));
  const meanDrop = preMeanR != null && postMeanR != null ? preMeanR - postMeanR : 0;

  // Decay probability = recent changepoint mass weighted by whether post-regime degraded
  const decayWeight = meanDrop > 0.05 ? clamp(meanDrop / Math.max(0.25, Math.abs(preMeanR ?? 0.5)), 0, 1) : 0;
  const decayProb = clamp(recentCpProb * decayWeight, 0, 1);
  const edgeDecayDetected = decayProb >= 0.45;
  const stabilityScore = clamp(1 - decayProb, 0, 1);

  return {
    hazardRate: H,
    recentChangepointProb: clamp(recentCpProb, 0, 1),
    decayProb,
    stabilityScore,
    edgeDecayDetected,
    mostLikelyRunLength: mapRun,
    preMeanR,
    postMeanR,
  };
}

/* ================================================================== */
/*  7. Risk-Constrained Kelly & CVaR (Busseti, Ryu, Boyd, 2016)       */
/* ================================================================== */

export interface RiskConstrainedKellyResult {
  /** Fraction of remaining drawdown room to risk per trade (0 if no positive edge). */
  constrainedFraction: number;
  /** Unconstrained empirical Kelly fraction for comparison. */
  unconstrainedFraction: number;
  /** Risk-aversion exponent lambda (guarantees P(DD >= 1-beta) <= beta^lambda). */
  lambda: number;
  /** 95% Conditional Value at Risk (Expected Shortfall) in R (positive magnitude). */
  cvar95R: number | null;
  /** Remaining drawdown room in dollars (from active firm account, or null). */
  remainingDrawdownRoomDollars: number | null;
  /** Safe dollar risk per trade = constrainedFraction * remainingDrawdownRoomDollars. */
  safeRiskDollars: number | null;
  /** Expected 5% tail loss in dollars at safe risk size. */
  cvar95Dollars: number | null;
}

/**
 * Busseti, Ryu, Boyd (2016) Risk-Constrained Kelly Gambling:
 *   max_f  E[ln(1 + f * R)]
 *   s.t.   E[(1 + f * R)^(-lambda)] <= 1
 *
 * With lambda = ln(1/eps) / ln(1/beta) = ln(20)/ln(2) ≈ 4.3219,
 * guarantees P(wealth ever drops below 50% of remaining drawdown room) <= 5%.
 */
export function computeRiskConstrainedKellyAndCVaR(
  rValues: number[],
  opts: {
    cautiousEdgeR: number | null;
    remainingDrawdownRoomDollars?: number | null;
    lambda?: number;
  },
): RiskConstrainedKellyResult {
  const lambda = opts.lambda ?? Math.log(20) / Math.log(2); // ~4.3219
  const room =
    opts.remainingDrawdownRoomDollars != null && opts.remainingDrawdownRoomDollars > 0
      ? opts.remainingDrawdownRoomDollars
      : null;

  if (rValues.length === 0) {
    return {
      constrainedFraction: 0,
      unconstrainedFraction: 0,
      lambda,
      cvar95R: null,
      remainingDrawdownRoomDollars: room,
      safeRiskDollars: null,
      cvar95Dollars: null,
    };
  }

  // CVaR 95% (average magnitude of worst 5% of trades in R)
  const sortedAsc = rValues.slice().sort((a, b) => a - b);
  const tailCount = Math.max(1, Math.ceil(sortedAsc.length * 0.05));
  const worstTail = sortedAsc.slice(0, tailCount);
  const tailMean = mean(worstTail)!;
  const cvar95R = Math.max(0, -tailMean);

  const worstR = sortedAsc[0];
  const sampleMean = mean(rValues)!;

  // Hard cap f so 1 + f * worstR >= 0.05 (prevents bankruptcy)
  const fDomainMax = worstR < -EPS ? Math.min(0.5, 0.95 / Math.abs(worstR)) : 0.25;

  // Objective & risk constraint helpers
  const logGrowth = (f: number) => {
    let s = 0;
    for (let i = 0; i < rValues.length; i++) {
      const v = 1 + f * rValues[i];
      if (v <= 1e-9) return -Infinity;
      s += Math.log(v);
    }
    return s / rValues.length;
  };

  const riskMoment = (f: number) => {
    let s = 0;
    for (let i = 0; i < rValues.length; i++) {
      const v = 1 + f * rValues[i];
      if (v <= 1e-9) return Infinity;
      s += Math.pow(v, -lambda);
    }
    return s / rValues.length;
  };

  // Golden-section search for unconstrained Kelly on [0, fDomainMax]
  let unconstrained = 0;
  if (sampleMean > EPS) {
    let a = 0;
    let b = fDomainMax;
    const gr = (Math.sqrt(5) - 1) / 2;
    for (let iter = 0; iter < 40; iter++) {
      const x1 = b - gr * (b - a);
      const x2 = a + gr * (b - a);
      if (logGrowth(x1) > logGrowth(x2)) b = x2;
      else a = x1;
    }
    unconstrained = (a + b) / 2;
  }

  // Zero constrained Kelly if cautious edge <= 0 or sample mean <= 0
  let constrained = 0;
  if (sampleMean > EPS && (opts.cautiousEdgeR == null || opts.cautiousEdgeR > 0)) {
    // Since riskMoment(f) is convex with riskMoment(0) = 1 and g'(0) = -lambda * E[R] < 0,
    // find largest f_feas <= fDomainMax with riskMoment(f) <= 1 via bisection.
    let fFeas = fDomainMax;
    if (riskMoment(fDomainMax) > 1) {
      let lo = 0;
      let hi = fDomainMax;
      for (let iter = 0; iter < 40; iter++) {
        const mid = (lo + hi) / 2;
        if (riskMoment(mid) <= 1) lo = mid;
        else hi = mid;
      }
      fFeas = lo;
    }
    // Maximize logGrowth on [0, fFeas]
    if (fFeas > 1e-6) {
      let a = 0;
      let b = fFeas;
      const gr = (Math.sqrt(5) - 1) / 2;
      for (let iter = 0; iter < 40; iter++) {
        const x1 = b - gr * (b - a);
        const x2 = a + gr * (b - a);
        if (logGrowth(x1) > logGrowth(x2)) b = x2;
        else a = x1;
      }
      constrained = Math.min(unconstrained, (a + b) / 2);
    }
  }

  const safeRiskDollars = room != null ? constrained * room : null;
  const cvar95Dollars = safeRiskDollars != null ? cvar95R * safeRiskDollars : null;

  return {
    constrainedFraction: constrained,
    unconstrainedFraction: unconstrained,
    lambda,
    cvar95R,
    remainingDrawdownRoomDollars: room,
    safeRiskDollars,
    cvar95Dollars,
  };
}

/* ================================================================== */
/*  8. Upgraded Math Edge Score (0–100)                               */
/*     30 DSR · 25 Posterior LB · 20 Survival · 15 Stability · 10 Tail*/
/* ================================================================== */

export interface UpgradedScoreResult {
  status: "ready" | "provisional" | "locked";
  score: number | null;
  oldScore: number | null;
  cappedAt30: boolean;
  /** Plain label: "Edge is real" ONLY if anytimeValid.edgeIsReal && !isSample. */
  verdict: string;
  edgeIsReal: boolean;
  unlockMessage: string | null;
  components: {
    deflatedSharpe: { points: number; max: 30; raw: number | null };
    posteriorExpectancy: { points: number; max: 25; raw: number | null };
    survival: { points: number; max: 20; raw: number | null };
    stability: { points: number; max: 15; raw: number | null };
    tailRisk: { points: number; max: 10; raw: number | null };
  };
}

/**
 * Upgraded Math Edge Score (0–100):
 *  - 30 pts: Deflated Sharpe probability: 30 * clamp((DSR - 0.5) / 0.5, 0, 1)
 *  - 25 pts: Posterior lower-bound expectancy: 25 * clamp(postLower95R / 0.25, 0, 1)
 *  - 20 pts: Survival: 20 * clamp(1 - RoR, 0, 1)
 *  - 15 pts: Walk-forward (70/30) & changepoint stability:
 *            15 * (0.5 * walkForwardRatio + 0.5 * changepointStability)
 *  - 10 pts: Tail risk (CVaR95 in R): 10 * clamp(1 - max(0, cvar95R - 1.0) / 1.5, 0, 1)
 *
 * Rules:
 *  - Locked under 30 trades
 *  - Provisional under 100 trades
 *  - Capped at 30 if expectancy <= 0
 *  - "Edge is real" ONLY when anytime-valid lower bound > 0 (and NEVER on sample data)
 *  - Sample data NEVER says "verified" or "Edge is real"
 */
export function computeUpgradedMathEdgeScore(params: {
  n: number;
  expectancy: number | null;
  dsr: number | null;
  posteriorLower95R: number | null;
  riskOfRuin: number | null;
  first70Expectancy: number | null;
  last30Expectancy: number | null;
  changepointStability: number;
  cvar95R: number | null;
  anytimeEdgeIsReal: boolean;
  isSample?: boolean;
  oldScore?: number | null;
}): UpgradedScoreResult {
  const {
    n,
    expectancy,
    dsr,
    posteriorLower95R,
    riskOfRuin,
    first70Expectancy,
    last30Expectancy,
    changepointStability,
    cvar95R,
    anytimeEdgeIsReal,
    isSample = false,
    oldScore = null,
  } = params;

  if (n < 30 || expectancy == null) {
    const remaining = Math.max(0, 30 - n);
    return {
      status: "locked",
      score: null,
      oldScore,
      cappedAt30: false,
      verdict: "Locked",
      edgeIsReal: false,
      unlockMessage: `${remaining} more trades with initial SL`,
      components: {
        deflatedSharpe: { points: 0, max: 30, raw: dsr },
        posteriorExpectancy: { points: 0, max: 25, raw: posteriorLower95R },
        survival: { points: 0, max: 20, raw: riskOfRuin != null ? 1 - riskOfRuin : null },
        stability: { points: 0, max: 15, raw: n >= 12 ? changepointStability : null },
        tailRisk: { points: 0, max: 10, raw: cvar95R },
      },
    };
  }

  const pDsr = dsr != null ? clamp((dsr - 0.5) / 0.5, 0, 1) * 30 : 0;
  const pPost = posteriorLower95R != null ? clamp(posteriorLower95R / 0.25, 0, 1) * 25 : 0;
  const survRaw = riskOfRuin != null ? clamp(1 - riskOfRuin, 0, 1) : 1;
  const pSurv = riskOfRuin != null ? survRaw * 20 : 10; // Neutral half-credit when no firm DD rule is configured

  let wfRatio = 0;
  if (first70Expectancy != null && last30Expectancy != null && first70Expectancy > EPS) {
    wfRatio = clamp(last30Expectancy / first70Expectancy, 0, 1);
  } else if (last30Expectancy != null && last30Expectancy > EPS && (first70Expectancy ?? 0) <= EPS) {
    wfRatio = 1;
  }
  const stabilityRaw = clamp(0.5 * wfRatio + 0.5 * clamp(changepointStability, 0, 1), 0, 1);
  const pStab = stabilityRaw * 15;

  const tailRaw = cvar95R != null ? clamp(1 - Math.max(0, cvar95R - 1.0) / 1.5, 0, 1) : 0;
  const pTail = tailRaw * 10;

  const rawTotal = pDsr + pPost + pSurv + pStab + pTail;
  const cappedAt30 = expectancy <= 0;
  const score = Math.round(cappedAt30 ? Math.min(30, rawTotal) : clamp(rawTotal, 0, 100));
  const status = n < 100 ? "provisional" : "ready";
  const edgeIsReal = !isSample && anytimeEdgeIsReal;

  let verdict: string;
  if (isSample) {
    verdict = "Sample preview";
  } else if (expectancy <= 0) {
    verdict = "No edge yet";
  } else if (edgeIsReal) {
    verdict = "Edge is real";
  } else if (status === "provisional") {
    verdict = "Early signal";
  } else {
    verdict = "Unproven edge";
  }

  return {
    status,
    score,
    oldScore,
    cappedAt30,
    verdict,
    edgeIsReal,
    unlockMessage: null,
    components: {
      deflatedSharpe: { points: Math.round(pDsr * 10) / 10, max: 30, raw: dsr },
      posteriorExpectancy: { points: Math.round(pPost * 10) / 10, max: 25, raw: posteriorLower95R },
      survival: { points: Math.round(pSurv * 10) / 10, max: 20, raw: riskOfRuin != null ? survRaw : null },
      stability: { points: Math.round(pStab * 10) / 10, max: 15, raw: stabilityRaw },
      tailRisk: { points: Math.round(pTail * 10) / 10, max: 10, raw: cvar95R },
    },
  };
}
