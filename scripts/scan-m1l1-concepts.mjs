#!/usr/bin/env node
/**
 * Server-side real-candle scanner for Month 1, Lesson 1 concepts:
 *   1. Consolidation (Equilibrium)
 *   2. Expansion (Order Block)
 *   3. Retracement (FVG / Order Block / 50%)
 *   4. Reversal (Liquidity Pool / Stop Run + Opposite Swing Break)
 *
 * Reads LSE_API_KEY from env or .env.local in memory ONLY (never logged or written).
 * Uses strictly CLOSED real candles from LSE vault across 1d, 4h, 1h.
 * Never edits or invents candles.
 */

import fs from "node:fs";
import path from "node:path";

const REPO_ROOT = "/Users/nandigamkanakeswararao/ox-test";
const OUT_PATH = process.argv[2] || "/tmp/m1l1_candidates_raw.json";

function readKey() {
  if (process.env.LSE_API_KEY) return process.env.LSE_API_KEY.trim();
  for (const name of [".env.local", ".env.development.local", ".env"]) {
    const p = path.join(REPO_ROOT, name);
    if (!fs.existsSync(p)) continue;
    const raw = fs.readFileSync(p, "utf8");
    const m = raw.match(/^\s*LSE_API_KEY\s*=\s*(.+)\s*$/m);
    if (m) return m[1].trim().replace(/^['"]|['"]$/g, "");
  }
  return null;
}

const API_KEY = readKey();
if (!API_KEY) {
  console.error("Missing LSE_API_KEY in environment or .env.local");
  process.exit(1);
}

const LSE_BASE = "https://api.londonstrategicedge.com/vault";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseTs(ts) {
  let iso = String(ts).trim().replace(" ", "T").replace(/(\.\d{3})\d*$/, "$1");
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += "Z";
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : Math.floor(ms / 1000);
}

async function fetchJson(url) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "x-api-key": API_KEY },
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return await res.json();
      if (res.status === 429 || res.status >= 500) {
        await sleep(1000 * attempt);
        continue;
      }
      return null;
    } catch {
      await sleep(1000 * attempt);
    }
  }
  return null;
}

async function fetchCatalog() {
  const raw = await fetchJson(`${LSE_BASE}/catalog`);
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : (raw.symbols ?? raw.data ?? []);
  const out = [];
  for (const it of items) {
    if (typeof it === "string") {
      out.push({ symbol: it, dataset: "unknown" });
    } else if (it && (it.symbol || it.ticker)) {
      out.push({
        symbol: String(it.symbol || it.ticker).trim(),
        dataset: String(it.dataset || "unknown").toLowerCase(),
      });
    }
  }
  return out;
}

async function fetchCandles(symbol, timeframe, start, end) {
  const params = new URLSearchParams({ symbol, timeframe, start, end, limit: "5000" });
  const raw = await fetchJson(`${LSE_BASE}/candles?${params}`);
  if (!raw) return [];
  const list = Array.isArray(raw) ? raw : (raw.data ?? raw.candles ?? raw.results ?? []);
  // Strictly closed candles only: cut off at 2026-12-25T00:00:00Z (yesterday UTC)
  const closedCutoff = Math.floor(Date.parse("2026-12-25T00:00:00Z") / 1000);
  const byTime = new Map();
  for (const r of list) {
    const time = parseTs(r.ts ?? r.datetime ?? r.date);
    const open = Number(r.o ?? r.open);
    const high = Number(r.h ?? r.high);
    const low = Number(r.l ?? r.low);
    const close = Number(r.c ?? r.close);
    const volume = Math.round(Number(r.v ?? r.volume ?? 0));
    if (time > 0 && time < closedCutoff && open > 0 && high >= low) {
      byTime.set(time, { time, open, high, low, close, volume });
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/** Precompute ATR14 array (Wilder/SMA14 of True Range). atr[i] uses bars [i-14..i-1] (strictly BEFORE bar i). */
function computePreAtr14(candles) {
  const tr = candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prev = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  });
  const atr = new Array(candles.length).fill(0);
  for (let i = 14; i < candles.length; i++) {
    let sum = 0;
    for (let k = i - 14; k < i; k++) sum += tr[k];
    atr[i] = sum / 14;
  }
  return atr;
}

/** Count distinct touches separated by at least `minSep` bars. */
function countDistinctTouches(indices, minSep = 3) {
  let count = 0;
  let last = -999;
  for (const idx of indices) {
    if (idx - last >= minSep) {
      count++;
      last = idx;
    }
  }
  return count;
}

function sliceContext(candles, startIdx, endIdx, preBars = 28, postBars = 20) {
  const s = Math.max(0, startIdx - preBars);
  const e = Math.min(candles.length - 1, endIdx + postBars);
  return {
    offset: s,
    candles: candles.slice(s, e + 1),
  };
}

function roundPrice(v) {
  if (!Number.isFinite(v)) return v;
  if (Math.abs(v) >= 100) return Number(v.toFixed(2));
  if (Math.abs(v) >= 10) return Number(v.toFixed(3));
  return Number(v.toFixed(5));
}

function scanSeries(candles, symbol, timeframe) {
  const found = {
    consolidation: [],
    expansion: [],
    retracement: [],
    reversal: [],
  };
  if (candles.length < 95) return found;

  const atr = computePreAtr14(candles);

  /* ====================================================================== */
  /* 1. CONSOLIDATION (+ coupled Expansion + coupled Retracement)           */
  /* ====================================================================== */
  let lastConsEnd = -999;
  const windowSizes = [20, 28, 38, 50];

  for (let i = 26; i < candles.length - 35; i++) {
    if (i < lastConsEnd + 8) continue;
    const atrPre = atr[i];
    if (atrPre <= 0) continue;

    let bestCons = null;
    for (const W of windowSizes) {
      if (i + W >= candles.length - 25) continue;
      const win = candles.slice(i, i + W);
      const bodyHighs = win.map((c) => Math.max(c.open, c.close));
      const bodyLows = win.map((c) => Math.min(c.open, c.close));
      const rangeHigh = Math.max(...bodyHighs);
      const rangeLow = Math.min(...bodyLows);
      const height = rangeHigh - rangeLow;
      if (height <= 0) continue;

      const heightAtr = height / atrPre;
      if (heightAtr > 4.0 || heightAtr < 0.85) continue;

      const drift = Math.abs(win[W - 1].close - win[0].open);
      const driftRatio = drift / height;
      if (driftRatio > 0.30) continue;

      // Top and bottom each touched at least twice (distinct touches)
      const topIndices = [];
      const botIndices = [];
      for (let k = 0; k < W; k++) {
        if (bodyHighs[k] >= rangeHigh - 0.18 * height) topIndices.push(k);
        if (bodyLows[k] <= rangeLow + 0.18 * height) botIndices.push(k);
      }
      const topTouches = countDistinctTouches(topIndices, 3);
      const botTouches = countDistinctTouches(botIndices, 3);
      if (topTouches < 2 || botTouches < 2) continue;

      // Penalize excessive wild wick excursions outside the body box
      const wickMax = Math.max(...win.map((c) => c.high));
      const wickMin = Math.min(...win.map((c) => c.low));
      const wickExcess = ((wickMax - rangeHigh) + (rangeLow - wickMin)) / height;
      if (wickExcess > 0.85) continue;

      // Cleanliness score
      const score =
        35 * (1 - driftRatio / 0.30) +
        25 * Math.min(1, (topTouches + botTouches - 3) / 4) +
        25 * Math.max(0, 1 - wickExcess / 0.85) +
        15 * (heightAtr >= 1.3 && heightAtr <= 3.0 ? 1 : 0.5);

      if (!bestCons || score > bestCons.score) {
        bestCons = {
          startIdx: i,
          endIdx: i + W - 1,
          W,
          atrPre,
          rangeHigh,
          rangeLow,
          height,
          heightAtr,
          driftRatio,
          topTouches,
          botTouches,
          wickExcess,
          eq: (rangeHigh + rangeLow) / 2,
          score,
        };
      }
    }

    if (!bestCons) continue;
    lastConsEnd = bestCons.endIdx;

    // Emit Consolidation candidate
    {
      const ctx = sliceContext(candles, bestCons.startIdx, bestCons.endIdx, 24, 18);
      found.consolidation.push({
        concept: "consolidation",
        symbol,
        timeframe,
        direction: "neutral",
        score: Number(bestCons.score.toFixed(1)),
        startTime: candles[bestCons.startIdx].time,
        endTime: candles[bestCons.endIdx].time,
        dateLabel: new Date(candles[bestCons.startIdx].time * 1000).toISOString().slice(0, 10),
        ruleValues: {
          candles: bestCons.W,
          heightAtr: Number(bestCons.heightAtr.toFixed(2)),
          topTouches: bestCons.topTouches,
          bottomTouches: bestCons.botTouches,
          driftPct: Number((bestCons.driftRatio * 100).toFixed(1)),
          atrPre: roundPrice(bestCons.atrPre),
          rangeHigh: roundPrice(bestCons.rangeHigh),
          rangeLow: roundPrice(bestCons.rangeLow),
          equilibrium: roundPrice(bestCons.eq),
        },
        marks: {
          rangeStartSec: candles[bestCons.startIdx].time,
          rangeEndSec: candles[bestCons.endIdx].time,
          rangeHigh: roundPrice(bestCons.rangeHigh),
          rangeLow: roundPrice(bestCons.rangeLow),
          equilibrium: roundPrice(bestCons.eq),
        },
        candles: ctx.candles,
      });
    }

    /* -------------------------------------------------------------------- */
    /* 2. EXPANSION (immediately following this Consolidation)              */
    /* -------------------------------------------------------------------- */
    // Look for a close outside the consolidation range within 1..3 bars after endIdx
    let breakIdx = -1;
    let expDir = null;
    for (let j = bestCons.endIdx + 1; j <= Math.min(bestCons.endIdx + 3, candles.length - 15); j++) {
      if (candles[j].close > bestCons.rangeHigh + 0.08 * bestCons.height) {
        breakIdx = j;
        expDir = "bullish";
        break;
      }
      if (candles[j].close < bestCons.rangeLow - 0.08 * bestCons.height) {
        breakIdx = j;
        expDir = "bearish";
        break;
      }
    }
    if (breakIdx === -1 || !expDir) continue;

    // Must travel >= range height within 5 candles after breakIdx, mostly large bodies
    const expEndLimit = Math.min(breakIdx + 4, candles.length - 12);
    let maxTravel = 0;
    let expPeakIdx = breakIdx;
    let expPeakPrice = expDir === "bullish" ? candles[breakIdx].high : candles[breakIdx].low;
    let largeBodyBars = 0;
    let dirBars = 0;
    let bodyRatioSum = 0;
    let barCount = 0;

    for (let j = breakIdx; j <= expEndLimit; j++) {
      const c = candles[j];
      barCount++;
      const fullRange = Math.max(1e-9, c.high - c.low);
      const body = expDir === "bullish" ? c.close - c.open : c.open - c.close;
      if (body > 0) {
        dirBars++;
        const br = body / fullRange;
        bodyRatioSum += br;
        if (br >= 0.55 && body >= 0.5 * bestCons.atrPre) largeBodyBars++;
      }
      const travel =
        expDir === "bullish"
          ? c.high - bestCons.rangeHigh
          : bestCons.rangeLow - c.low;
      if (travel > maxTravel) {
        maxTravel = travel;
        expPeakIdx = j;
        expPeakPrice = expDir === "bullish" ? c.high : c.low;
      }
    }

    const travelRatio = maxTravel / bestCons.height;
    const avgBodyRatio = dirBars > 0 ? bodyRatioSum / dirBars : 0;
    if (travelRatio < 1.0 || largeBodyBars < 2 || dirBars < Math.ceil(barCount * 0.6)) continue;

    // Find Order Block (last opposing-close candle within 1..4 bars before breakIdx)
    let obIdx = Math.max(bestCons.startIdx, breakIdx - 1);
    for (let j = breakIdx - 1; j >= Math.max(bestCons.startIdx, breakIdx - 4); j--) {
      const isOpp =
        expDir === "bullish"
          ? candles[j].close < candles[j].open
          : candles[j].close > candles[j].open;
      if (isOpp) {
        obIdx = j;
        break;
      }
    }
    const obCandle = candles[obIdx];
    const moveOriginPrice =
      expDir === "bullish"
        ? Math.min(...candles.slice(Math.max(bestCons.startIdx, obIdx - 1), breakIdx + 1).map((c) => c.low))
        : Math.max(...candles.slice(Math.max(bestCons.startIdx, obIdx - 1), breakIdx + 1).map((c) => c.high));

    // Find 3-candle FVG inside the expansion leg
    let fvg = null;
    for (let j = breakIdx; j <= Math.max(breakIdx, expPeakIdx - 1); j++) {
      if (j - 1 < 0 || j + 1 >= candles.length) continue;
      if (expDir === "bullish" && candles[j + 1].low > candles[j - 1].high) {
        fvg = { low: candles[j - 1].high, high: candles[j + 1].low, midTime: candles[j].time };
        break;
      }
      if (expDir === "bearish" && candles[j + 1].high < candles[j - 1].low) {
        fvg = { low: candles[j + 1].high, high: candles[j - 1].low, midTime: candles[j].time };
        break;
      }
    }

    const expScore =
      35 * Math.min(1, travelRatio / 2.2) +
      30 * Math.min(1, avgBodyRatio / 0.78) +
      20 * Math.min(1, largeBodyBars / 3) +
      15 * (bestCons.score / 100);

    {
      const ctx = sliceContext(candles, bestCons.startIdx, expPeakIdx, 20, 18);
      found.expansion.push({
        concept: "expansion",
        symbol,
        timeframe,
        direction: expDir,
        score: Number(expScore.toFixed(1)),
        startTime: candles[bestCons.startIdx].time,
        endTime: candles[expPeakIdx].time,
        dateLabel: new Date(candles[breakIdx].time * 1000).toISOString().slice(0, 10),
        ruleValues: {
          rangeCandles: bestCons.W,
          travelVsRange: Number(travelRatio.toFixed(2)),
          largeBodyBars,
          avgBodyPct: Number((avgBodyRatio * 100).toFixed(0)),
          atrPre: roundPrice(bestCons.atrPre),
          rangeHigh: roundPrice(bestCons.rangeHigh),
          rangeLow: roundPrice(bestCons.rangeLow),
          expansionPeak: roundPrice(expPeakPrice),
        },
        marks: {
          rangeStartSec: candles[bestCons.startIdx].time,
          rangeEndSec: candles[bestCons.endIdx].time,
          rangeHigh: roundPrice(bestCons.rangeHigh),
          rangeLow: roundPrice(bestCons.rangeLow),
          equilibrium: roundPrice(bestCons.eq),
          breakSec: candles[breakIdx].time,
          expPeakSec: candles[expPeakIdx].time,
          expPeakPrice: roundPrice(expPeakPrice),
          obSec: obCandle.time,
          obHigh: roundPrice(obCandle.high),
          obLow: roundPrice(obCandle.low),
        },
        candles: ctx.candles,
      });
    }

    /* -------------------------------------------------------------------- */
    /* 3. RETRACEMENT (pullback after this Expansion to FVG / OB / 50%)     */
    /* -------------------------------------------------------------------- */
    const moveMid = (moveOriginPrice + expPeakPrice) / 2;
    let retIdx = -1;
    let retLevelType = null;
    let retLevelPrice = moveMid;
    let invalidated = false;

    for (let j = expPeakIdx + 1; j <= Math.min(expPeakIdx + 18, candles.length - 8); j++) {
      const c = candles[j];
      if (expDir === "bullish") {
        if (c.close < moveOriginPrice) { invalidated = true; break; }
        if (fvg && c.low <= fvg.high && c.close >= moveOriginPrice) {
          retIdx = j; retLevelType = "FVG"; retLevelPrice = (fvg.low + fvg.high) / 2; break;
        }
        if (c.low <= obCandle.high && c.close >= moveOriginPrice) {
          retIdx = j; retLevelType = "Order Block"; retLevelPrice = obCandle.high; break;
        }
        if (c.low <= moveMid && c.close >= moveOriginPrice) {
          retIdx = j; retLevelType = "50% Equilibrium"; retLevelPrice = moveMid; break;
        }
      } else {
        if (c.close > moveOriginPrice) { invalidated = true; break; }
        if (fvg && c.high >= fvg.low && c.close <= moveOriginPrice) {
          retIdx = j; retLevelType = "FVG"; retLevelPrice = (fvg.low + fvg.high) / 2; break;
        }
        if (c.high >= obCandle.low && c.close <= moveOriginPrice) {
          retIdx = j; retLevelType = "Order Block"; retLevelPrice = obCandle.low; break;
        }
        if (c.high >= moveMid && c.close <= moveOriginPrice) {
          retIdx = j; retLevelType = "50% Equilibrium"; retLevelPrice = moveMid; break;
        }
      }
    }

    if (retIdx !== -1 && !invalidated) {
      // Check post-retracement outcome (continued vs failed) over next 12 bars
      let outcome = "held";
      let outcomeIdx = Math.min(retIdx + 8, candles.length - 1);
      for (let j = retIdx + 1; j <= Math.min(retIdx + 14, candles.length - 1); j++) {
        const c = candles[j];
        if (expDir === "bullish") {
          if (c.high > expPeakPrice) { outcome = "continued"; outcomeIdx = j; break; }
          if (c.close < moveOriginPrice) { outcome = "failed"; outcomeIdx = j; break; }
        } else {
          if (c.low < expPeakPrice) { outcome = "continued"; outcomeIdx = j; break; }
          if (c.close > moveOriginPrice) { outcome = "failed"; outcomeIdx = j; break; }
        }
      }

      const retBars = retIdx - expPeakIdx;
      const retScore =
        30 * (retLevelType === "FVG" ? 1 : retLevelType === "Order Block" ? 0.92 : 0.85) +
        30 * (outcome === "continued" ? 1 : outcome === "failed" ? 0.72 : 0.5) +
        20 * (retBars >= 2 && retBars <= 10 ? 1 : 0.6) +
        20 * (expScore / 100);

      const ctx = sliceContext(candles, bestCons.startIdx, outcomeIdx, 18, 12);
      found.retracement.push({
        concept: "retracement",
        symbol,
        timeframe,
        direction: expDir,
        outcome,
        score: Number(retScore.toFixed(1)),
        startTime: candles[breakIdx].time,
        endTime: candles[retIdx].time,
        dateLabel: new Date(candles[retIdx].time * 1000).toISOString().slice(0, 10),
        ruleValues: {
          targetLevel: retLevelType,
          barsToReturn: retBars,
          outcome,
          travelVsRange: Number(travelRatio.toFixed(2)),
          moveOrigin: roundPrice(moveOriginPrice),
          expansionPeak: roundPrice(expPeakPrice),
          retracementLevel: roundPrice(retLevelPrice),
          atrPre: roundPrice(bestCons.atrPre),
        },
        marks: {
          rangeStartSec: candles[bestCons.startIdx].time,
          rangeEndSec: candles[bestCons.endIdx].time,
          rangeHigh: roundPrice(bestCons.rangeHigh),
          rangeLow: roundPrice(bestCons.rangeLow),
          breakSec: candles[breakIdx].time,
          expPeakSec: candles[expPeakIdx].time,
          expPeakPrice: roundPrice(expPeakPrice),
          moveOriginPrice: roundPrice(moveOriginPrice),
          retSec: candles[retIdx].time,
          retLevelPrice: roundPrice(retLevelPrice),
          retLevelType,
          fvgLow: fvg ? roundPrice(fvg.low) : null,
          fvgHigh: fvg ? roundPrice(fvg.high) : null,
          outcomeSec: candles[outcomeIdx].time,
        },
        candles: ctx.candles,
      });
    }
  }

  /* ====================================================================== */
  /* 4. REVERSAL (Sweep old swing -> close back -> >= 2 ATR + opp swing brk)*/
  /* ====================================================================== */
  // Identify clear 5-bar fractal swing highs and swing lows
  const swingHighs = [];
  const swingLows = [];
  for (let i = 5; i < candles.length - 5; i++) {
    let isH = true;
    let isL = true;
    for (let k = i - 5; k <= i + 5; k++) {
      if (k === i) continue;
      if (candles[k].high >= candles[i].high) isH = false;
      if (candles[k].low <= candles[i].low) isL = false;
    }
    if (isH) swingHighs.push(i);
    if (isL) swingLows.push(i);
  }

  let lastRevIdx = -999;
  for (let i = 28; i < candles.length - 20; i++) {
    if (i - lastRevIdx < 16) continue;
    const atrPre = atr[i];
    if (atrPre <= 0) continue;

    // Bearish reversal: sweeps an old swing high (8..45 bars ago), closes back below it
    const oldHighIdx = [...swingHighs]
      .reverse()
      .find((idx) => idx <= i - 8 && idx >= i - 45);
    if (oldHighIdx !== undefined) {
      const oldHigh = candles[oldHighIdx].high;
      // Ensure no earlier bar between oldHighIdx and i already broke above oldHigh
      let untouched = true;
      for (let k = oldHighIdx + 1; k < i; k++) {
        if (candles[k].high > oldHigh) { untouched = false; break; }
      }
      const c = candles[i];
      const nextC = candles[i + 1];
      const sweptAndClosedBack =
        untouched &&
        c.high > oldHigh + 0.08 * atrPre &&
        c.high < oldHigh + 1.6 * atrPre &&
        (c.close < oldHigh || (nextC && nextC.close < oldHigh));

      if (sweptAndClosedBack) {
        // Last opposite swing low between oldHighIdx and i
        const oppLowIdx = [...swingLows].reverse().find((idx) => idx > oldHighIdx && idx < i);
        if (oppLowIdx !== undefined) {
          const oppLow = candles[oppLowIdx].low;
          const sweepHigh = Math.max(c.high, nextC && c.close >= oldHigh ? nextC.high : c.high);
          let breakSwingIdx = -1;
          let maxDrop = 0;
          let dropIdx = i;
          for (let j = i + 1; j <= Math.min(i + 16, candles.length - 5); j++) {
            if (candles[j].high > sweepHigh + 0.15 * atrPre) break;
            const d = sweepHigh - candles[j].low;
            if (d > maxDrop) { maxDrop = d; dropIdx = j; }
            if (breakSwingIdx === -1 && candles[j].close < oppLow) breakSwingIdx = j;
          }
          const moveAtr = maxDrop / atrPre;
          if (moveAtr >= 2.0 && breakSwingIdx !== -1) {
            const score =
              35 * Math.min(1, moveAtr / 4.0) +
              25 * (c.close < oldHigh ? 1 : 0.75) +
              20 * Math.min(1, (i - oldHighIdx) / 25) +
              20 * (breakSwingIdx - i <= 8 ? 1 : 0.65);

            const ctx = sliceContext(candles, oldHighIdx, Math.max(dropIdx, breakSwingIdx), 16, 12);
            found.reversal.push({
              concept: "reversal",
              symbol,
              timeframe,
              direction: "bearish",
              score: Number(score.toFixed(1)),
              startTime: candles[oldHighIdx].time,
              endTime: candles[breakSwingIdx].time,
              dateLabel: new Date(candles[i].time * 1000).toISOString().slice(0, 10),
              ruleValues: {
                sweptLevel: roundPrice(oldHigh),
                sweepExtreme: roundPrice(sweepHigh),
                oppositeSwing: roundPrice(oppLow),
                moveAtr: Number(moveAtr.toFixed(2)),
                barsToBreak: breakSwingIdx - i,
                atrPre: roundPrice(atrPre),
              },
              marks: {
                oldSwingSec: candles[oldHighIdx].time,
                oldSwingPrice: roundPrice(oldHigh),
                sweepSec: candles[i].time,
                sweepExtreme: roundPrice(sweepHigh),
                oppSwingSec: candles[oppLowIdx].time,
                oppSwingPrice: roundPrice(oppLow),
                breakSec: candles[breakSwingIdx].time,
              },
              candles: ctx.candles,
            });
            lastRevIdx = breakSwingIdx;
            continue;
          }
        }
      }
    }

    // Bullish reversal: sweeps an old swing low (8..45 bars ago), closes back above it
    const oldLowIdx = [...swingLows]
      .reverse()
      .find((idx) => idx <= i - 8 && idx >= i - 45);
    if (oldLowIdx !== undefined) {
      const oldLow = candles[oldLowIdx].low;
      let untouched = true;
      for (let k = oldLowIdx + 1; k < i; k++) {
        if (candles[k].low < oldLow) { untouched = false; break; }
      }
      const c = candles[i];
      const nextC = candles[i + 1];
      const sweptAndClosedBack =
        untouched &&
        c.low < oldLow - 0.08 * atrPre &&
        c.low > oldLow - 1.6 * atrPre &&
        (c.close > oldLow || (nextC && nextC.close > oldLow));

      if (sweptAndClosedBack) {
        const oppHighIdx = [...swingHighs].reverse().find((idx) => idx > oldLowIdx && idx < i);
        if (oppHighIdx !== undefined) {
          const oppHigh = candles[oppHighIdx].high;
          const sweepLow = Math.min(c.low, nextC && c.close <= oldLow ? nextC.low : c.low);
          let breakSwingIdx = -1;
          let maxRise = 0;
          let riseIdx = i;
          for (let j = i + 1; j <= Math.min(i + 16, candles.length - 5); j++) {
            if (candles[j].low < sweepLow - 0.15 * atrPre) break;
            const r = candles[j].high - sweepLow;
            if (r > maxRise) { maxRise = r; riseIdx = j; }
            if (breakSwingIdx === -1 && candles[j].close > oppHigh) breakSwingIdx = j;
          }
          const moveAtr = maxRise / atrPre;
          if (moveAtr >= 2.0 && breakSwingIdx !== -1) {
            const score =
              35 * Math.min(1, moveAtr / 4.0) +
              25 * (c.close > oldLow ? 1 : 0.75) +
              20 * Math.min(1, (i - oldLowIdx) / 25) +
              20 * (breakSwingIdx - i <= 8 ? 1 : 0.65);

            const ctx = sliceContext(candles, oldLowIdx, Math.max(riseIdx, breakSwingIdx), 16, 12);
            found.reversal.push({
              concept: "reversal",
              symbol,
              timeframe,
              direction: "bullish",
              score: Number(score.toFixed(1)),
              startTime: candles[oldLowIdx].time,
              endTime: candles[breakSwingIdx].time,
              dateLabel: new Date(candles[i].time * 1000).toISOString().slice(0, 10),
              ruleValues: {
                sweptLevel: roundPrice(oldLow),
                sweepExtreme: roundPrice(sweepLow),
                oppositeSwing: roundPrice(oppHigh),
                moveAtr: Number(moveAtr.toFixed(2)),
                barsToBreak: breakSwingIdx - i,
                atrPre: roundPrice(atrPre),
              },
              marks: {
                oldSwingSec: candles[oldLowIdx].time,
                oldSwingPrice: roundPrice(oldLow),
                sweepSec: candles[i].time,
                sweepExtreme: roundPrice(sweepLow),
                oppSwingSec: candles[oppHighIdx].time,
                oppSwingPrice: roundPrice(oppHigh),
                breakSec: candles[breakSwingIdx].time,
              },
              candles: ctx.candles,
            });
            lastRevIdx = breakSwingIdx;
          }
        }
      }
    }
  }

  return found;
}

async function main() {
  const catalog = await fetchCatalog();
  console.log(`LSE catalog total symbols: ${catalog.length}`);
  const byDataset = {};
  for (const c of catalog) {
    byDataset[c.dataset] = byDataset[c.dataset] || [];
    byDataset[c.dataset].push(c.symbol);
  }
  for (const ds of ["futures", "fx", "commodity", "crypto"]) {
    console.log(`${ds} (${(byDataset[ds] || []).length}):`, (byDataset[ds] || []).slice(0, 20).join(", "));
  }

  // Pick a broad multi-asset universe directly from LSE's real catalog across futures, fx, commodity, crypto
  const pickFrom = (ds, patterns, limit) => {
    const list = byDataset[ds] || [];
    const out = [];
    for (const pat of patterns) {
      const hit = list.find((s) => pat.test(s) && !out.includes(s));
      if (hit) out.push(hit);
      if (out.length >= limit) break;
    }
    for (const s of list) {
      if (out.length >= limit) break;
      if (!out.includes(s)) out.push(s);
    }
    return out;
  };

  const universe = Array.from(new Set([
    ...pickFrom("futures", [/^NQ/i, /^ES/i, /^GC/i, /^CL/i, /^YM/i, /^6E/i], 5),
    ...pickFrom("fx", [/EUR.?USD/i, /GBP.?USD/i, /USD.?JPY/i, /AUD.?USD/i], 4),
    ...pickFrom("commodity", [/XAU|GOLD|GC/i, /WTI|OIL|CL|BRENT/i, /XAG|SILVER/i], 3),
    ...pickFrom("crypto", [/BTC/i, /ETH/i], 1),
  ]));
  console.log("Scanning universe:", universe.join(", "));

  const tfWindows = [
    { tf: "1d", start: "2024-01-01", end: "2026-12-25" },
    { tf: "4h", start: "2025-09-01", end: "2026-12-25" },
    { tf: "1h", start: "2026-06-01", end: "2026-12-25" },
  ];

  const buckets = {
    consolidation: [],
    expansion: [],
    retracement: [],
    reversal: [],
  };

  for (const sym of universe) {
    for (const { tf, start, end } of tfWindows) {
      const candles = await fetchCandles(sym, tf, start, end);
      if (candles.length < 95) continue;
      const hits = scanSeries(candles, sym, tf);
      for (const k of Object.keys(buckets)) buckets[k].push(...hits[k]);
      console.log(
        `  ${sym.padEnd(7)} ${tf.padEnd(3)} ${String(candles.length).padStart(4)} bars -> ` +
        `C:${hits.consolidation.length} E:${hits.expansion.length} Ret:${hits.retracement.length} Rev:${hits.reversal.length}`
      );
      await sleep(180);
    }
  }

  // Diverse top selection: pick top 16 per concept while spreading across symbols & timeframes
  const top = {};
  for (const [concept, arr] of Object.entries(buckets)) {
    arr.sort((a, b) => b.score - a.score);
    const picked = [];
    const symCount = {};
    const tfCount = {};
    // First pass: max 2 per symbol, spread across timeframes
    for (const item of arr) {
      if (picked.length >= 14) break;
      if ((symCount[item.symbol] || 0) >= 2) continue;
      // Avoid duplicate overlapping time on same symbol
      if (picked.some((p) => p.symbol === item.symbol && p.timeframe === item.timeframe && Math.abs(p.startTime - item.startTime) < 86400 * 5)) continue;
      picked.push(item);
      symCount[item.symbol] = (symCount[item.symbol] || 0) + 1;
      tfCount[item.timeframe] = (tfCount[item.timeframe] || 0) + 1;
    }
    // Fill up to 14 if needed
    for (const item of arr) {
      if (picked.length >= 14) break;
      if (picked.includes(item)) continue;
      picked.push(item);
    }
    top[concept] = picked.map((p, idx) => ({
      id: `${concept}-${idx + 1}-${p.symbol.replace(/[^A-Za-z0-9]/g, "")}-${p.timeframe}-${p.dateLabel}`,
      ...p,
    }));
    console.log(`\n${concept.toUpperCase()}: total=${arr.length}, shortlisted=${top[concept].length}, symbols=${[...new Set(top[concept].map((x) => x.symbol))].join(",")}, tfs=${[...new Set(top[concept].map((x) => x.timeframe))].join(",")}`);
  }

  fs.writeFileSync(OUT_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), universe, counts: Object.fromEntries(Object.entries(buckets).map(([k, v]) => [k, v.length])), candidates: top }, null, 2));
  console.log(`\nSaved raw shortlist to ${OUT_PATH}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
