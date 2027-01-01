import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CandleData } from "../../src/lib/backtesting/data/types.ts";
import {
  applyPriceZoomSnapshot,
  capturePriceZoomSnapshot,
  visibleCandlePriceBounds,
} from "../../src/lib/backtesting/scale-transfer.ts";

function makeSeries(base: number, step: number, count: number): CandleData[] {
  const out: CandleData[] = [];
  for (let i = 0; i < count; i++) {
    const low = base + i * step;
    const high = low + step * 2;
    out.push({
      time: 1700000000 + i * 60,
      open: low + step * 0.5,
      high,
      low,
      close: low + step * 1.5,
      volume: 100,
    });
  }
  return out;
}

describe("backtesting scale-transfer (time & price compression percentage across symbols)", () => {
  it("preserves exact vertical compression percentage from NQ (~29,000) to ES (~6,000) and EURUSD (~1.08)", () => {
    const nq = makeSeries(29000, 10, 100); // visible 50..99 -> low 29500, high 30010, span 510
    const es = makeSeries(6000, 2, 100);   // visible 50..99 -> low 6100, high 6202, span 102
    const fx = makeSeries(1.08, 0.0005, 100);

    const nqBounds = visibleCandlePriceBounds(nq, 99, 50, 110, 0.25)!;
    assert.equal(nqBounds.min, 29500);
    assert.equal(nqBounds.max, 30010);
    assert.equal(nqBounds.span, 510);

    // User compresses NQ vertically so visible price range is 2.5x the candle span (candles occupy 40% height)
    const compressedVisSpan = nqBounds.span * 2.5;
    const snap = capturePriceZoomSnapshot(
      false,
      { from: nqBounds.center - compressedVisSpan / 2, to: nqBounds.center + compressedVisSpan / 2 },
      nq,
      99,
      50,
      110,
      0.25,
    );
    assert.equal(snap.auto, false);
    assert.ok(Math.abs((snap.spanRatio ?? 0) - 2.5) < 1e-9);
    assert.ok(Math.abs(snap.centerOffsetRatio ?? 0) < 1e-9);

    // Apply to ES
    const esRange = applyPriceZoomSnapshot(snap, es, 99, 50, 110, 0.25)!;
    const esBounds = visibleCandlePriceBounds(es, 99, 50, 110, 0.25)!;
    assert.ok(Math.abs((esRange.to - esRange.from) / esBounds.span - 2.5) < 1e-9);
    assert.ok(Math.abs((esRange.from + esRange.to) / 2 - esBounds.center) < 1e-9);

    // Round-trip from ES -> EURUSD (zero drift)
    const snap2 = capturePriceZoomSnapshot(false, esRange, es, 99, 50, 110, 0.25);
    const fxRange = applyPriceZoomSnapshot(snap2, fx, 99, 50, 110, 0.0001)!;
    const fxBounds = visibleCandlePriceBounds(fx, 99, 50, 110, 0.0001)!;
    assert.ok(Math.abs((fxRange.to - fxRange.from) / fxBounds.span - 2.5) < 1e-9);
  });

  it("preserves vertical expansion (< 1x span) and vertical pan offset", () => {
    const nq = makeSeries(29000, 10, 100);
    const gc = makeSeries(2700, 1, 100);
    const nqBounds = visibleCandlePriceBounds(nq, 99, 60, 105, 0.25)!;

    // Expand vertically (0.6x span) and pan upward (+0.3 * dataSpan)
    const visSpan = nqBounds.span * 0.6;
    const visCenter = nqBounds.center + nqBounds.span * 0.3;
    const snap = capturePriceZoomSnapshot(
      false,
      { from: visCenter - visSpan / 2, to: visCenter + visSpan / 2 },
      nq,
      99,
      60,
      105,
      0.25,
    );
    const gcRange = applyPriceZoomSnapshot(snap, gc, 99, 60, 105, 0.1)!;
    const gcBounds = visibleCandlePriceBounds(gc, 99, 60, 105, 0.1)!;

    assert.ok(Math.abs((gcRange.to - gcRange.from) / gcBounds.span - 0.6) < 1e-9);
    assert.ok(Math.abs(((gcRange.from + gcRange.to) / 2 - gcBounds.center) / gcBounds.span - 0.3) < 1e-9);
  });

  it("returns autoScale when outgoing chart had autoScale enabled", () => {
    const nq = makeSeries(29000, 10, 50);
    const snap = capturePriceZoomSnapshot(true, { from: 28000, to: 31000 }, nq, 49, 0, 50, 0.25);
    assert.equal(snap.auto, true);
    assert.equal(applyPriceZoomSnapshot(snap, nq, 49, 0, 50, 0.25), null);
  });
});
