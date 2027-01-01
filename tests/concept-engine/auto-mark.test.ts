import assert from "node:assert/strict";
import type { DrawingObject } from "@/lib/backtesting/types";
import {
  buildVirtualAutoDrawings,
  clearAllVirtualAutoMarks,
  createEmptyAutoMarkSidecar,
  extractConceptIdFromVirtualId,
  isVirtualAutoDrawingId,
  loadAutoMarkSidecar,
  recordAdoptedConcept,
  recordDeletedAdoptedDrawing,
  recordDeletedConcept,
  remarkAllAutoMarks,
  saveAutoMarkSidecar,
  setAutoMarkSwitch,
} from "@/lib/concept-engine/auto-mark";
import { getStableConceptId } from "@/lib/concept-engine/stable-id";
import type { ConceptObject, ConceptTimeframe, ConceptType } from "@/lib/concept-engine/types";

function makeConcept(
  id: string,
  type: ConceptType,
  timeframe: ConceptTimeframe,
  startTime: number,
  confirmedAt: number,
  low: number,
  high: number,
  overrides: Partial<ConceptObject> = {},
): ConceptObject {
  return {
    id,
    symbol: "MNQ",
    type,
    category:
      type === "order_block" || type === "breaker_block" || type === "mitigation_block" || type === "suspension_block"
        ? "blocks"
        : type === "bisi" || type === "sibi" || type === "ifvg" || type === "fpfvg" || type === "liquidity_void"
          ? "fvg"
          : "liquidity",
    timeframe,
    direction: "bullish",
    status: "active",
    high,
    low,
    midpoint: (high + low) / 2,
    startTime,
    endTime: null,
    confirmedAt,
    label: id,
    reason: "test",
    lectureRef: "test",
    priority: 7,
    ...overrides,
  };
}

class MemoryStorage implements Pick<Storage, "getItem" | "setItem"> {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

export function runAutoMarkTests() {
  const t0 = 1_765_375_200; // 2026-12-10 09:00 ET
  const t1 = t0 + 1800;     // 09:30 ET
  const t2 = t0 + 3600;     // 10:00 ET
  const t3 = t0 + 5400;     // 10:30 ET

  const pdh = makeConcept("pdh_1", "pdh", "1D", t0 - 86400, t0 - 3600, 20_200, 20_200, { label: "PDH" });
  const pwc = makeConcept("pwc_1", "pwc", "1W", t0 - 86400 * 3, t0 - 3600, 20_100, 20_100, { label: "PWC" });
  const lb20 = makeConcept("lb_20h", "lookback_high", "1D", t0 - 86400 * 2, t0 - 3600, 20_350, 20_350, { label: "20D High" });
  const lb40 = makeConcept("lb_40h", "lookback_high", "1D", t0 - 86400 * 2, t0 - 3600, 20_450, 20_450, { label: "40D High" });
  const ob4h = makeConcept("ob_4h", "order_block", "4h", t0 - 14400, t0 - 3600, 19_940, 19_980, { label: "4H Bull OB" });
  const fvg1h = makeConcept("fvg_1h", "bisi", "1h", t0 - 7200, t0 - 3600, 19_960, 19_990, { label: "1H BISI" });
  const fpfvg = makeConcept("fpfvg_1", "fpfvg", "1m", t1, t1 + 180, 20_000, 20_015, { label: "1st FVG", qualified: true });
  const rthOrg = makeConcept("org_1", "rth_org_gap", "1m", t1, t1 + 60, 19_980, 20_020, { label: "RTH ORG" });
  const futureIfvg = makeConcept("ifvg_future", "ifvg", "1m", t2, t3, 20_000, 20_015, { label: "IFVG", direction: "bearish", originConceptId: "fpfvg_1" });

  // 1. STABLE CONCEPT ID TESTS
  //    Same ID across reload, rewind & forward, density change, Clean/All toggle, and partial geometry fill
  const fvg1hPartiallyFilled: ConceptObject = {
    ...fvg1h,
    id: "different_runtime_id_after_reload",
    high: 19_982, // partially filled
    midpoint: 19_971,
    endTime: t2,
    priority: 9,
  };
  assert.equal(
    getStableConceptId(fvg1h),
    getStableConceptId(fvg1hPartiallyFilled),
    "Partial FVG fill / reload / priority change MUST keep identical stable ID",
  );
  // Lookback 20D vs 40D sharing same anchorTime must have distinct stable IDs
  assert.notEqual(
    getStableConceptId(lb20),
    getStableConceptId(lb40),
    "20D High and 40D High must produce distinct stable IDs",
  );
  // Different symbols must not collide
  assert.notEqual(
    getStableConceptId(pdh),
    getStableConceptId({ ...pdh, symbol: "MES" }),
    "MNQ and MES concepts must produce distinct stable IDs",
  );

  // 2. DELETION TOMBSTONE INVARIANCE (reload, rewind/forward, density, Clean/All)
  const storage = new MemoryStorage();
  const sessionId = "sess_stable_test";
  let sidecar = createEmptyAutoMarkSidecar(sessionId);
  const fvgStableId = getStableConceptId(fvg1h);

  // Delete 1H BISI
  sidecar = recordDeletedConcept(sidecar, fvgStableId, 1000);
  saveAutoMarkSidecar(sidecar, storage);

  // Simulate full reload from storage
  const reloaded = loadAutoMarkSidecar(sessionId, storage);
  assert.deepEqual(reloaded.deleted, [fvgStableId]);

  const allConcepts = [pdh, pwc, lb20, lb40, ob4h, fvg1h, fpfvg, rthOrg, futureIfvg];

  // Check across Clean, Show All, rewind (t1), forward (t2, t3), and partial fill geometry update
  for (const [viewMode, rt, list] of [
    ["clean", t2, allConcepts],
    ["show_all", t2, allConcepts],
    ["clean", t1, allConcepts],
    ["clean", t3, [...allConcepts.filter((c) => c.id !== fvg1h.id), fvg1hPartiallyFilled]],
  ] as const) {
    const res = buildVirtualAutoDrawings({
      concepts: list,
      replayTime: rt,
      sidecar: reloaded,
      userDrawings: [],
      profile: "my_setup",
      viewMode,
    });
    assert.equal(
      res.virtualDrawings.some((d) => extractConceptIdFromVirtualId(d.id) === fvgStableId),
      false,
      `Deleted item must NEVER return (${viewMode} @ ${rt})`,
    );
    assert.equal(
      res.handledConceptIds.has(fvg1h.id) || res.handledConceptIds.has(fvg1hPartiallyFilled.id),
      true,
      "Deleted item must stay suppressed from background overlay too",
    );
  }

  // 3. ADOPT-ON-TOUCH + QUIET INVALIDATION BADGE
  const obStableId = getStableConceptId(ob4h);
  const initialBuild = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t2,
    sidecar: reloaded,
    userDrawings: [],
  });
  const virtualOb = initialBuild.virtualDrawings.find(
    (d) => extractConceptIdFromVirtualId(d.id) === obStableId,
  );
  assert.ok(virtualOb, "4H OB should be emitted as a virtual auto-marked drawing");
  assert.equal(isVirtualAutoDrawingId(virtualOb.id), true);

  // Trader moves/resizes/restyles it -> adopted into v1 user drawings
  const userAdoptedDrawing: DrawingObject = {
    ...virtualOb,
    id: "drw_user_adopted_1",
    color: "#2962FF", // user restyled
    points: [
      { time: ob4h.startTime, price: 19_985 }, // user moved
      { time: t2, price: 19_935 },
    ],
  };
  let sidecarAfterAdopt = recordAdoptedConcept(reloaded, obStableId, userAdoptedDrawing.id, 2000);

  // Later at t3, the underlying 4H OB becomes mitigated/inverted
  const ob4hMitigated: ConceptObject = { ...ob4h, status: "mitigated" };
  const afterMitigation = buildVirtualAutoDrawings({
    concepts: [pdh, ob4hMitigated, fpfvg, rthOrg],
    allConcepts: [pdh, ob4hMitigated, fpfvg, rthOrg, futureIfvg],
    replayTime: t3,
    sidecar: sidecarAfterAdopt,
    userDrawings: [userAdoptedDrawing],
  });

  // Engine MUST NOT emit a duplicate virtual OB or overwrite the user's adopted drawing
  assert.equal(
    afterMitigation.virtualDrawings.some((d) => extractConceptIdFromVirtualId(d.id) === obStableId),
    false,
    "Adopted concept must not emit a duplicate virtual drawing",
  );
  assert.equal(userAdoptedDrawing.color, "#2962FF", "User adopted drawing style must remain untouched");
  assert.equal(
    afterMitigation.metaByDrawingId.get(userAdoptedDrawing.id)?.invalidationBadge,
    "Mitigated",
    "Adopted drawing whose concept later mitigated must show a quiet badge",
  );

  // Deleting an adopted user drawing tombstones the concept so virtual does not resurrect
  sidecarAfterAdopt = recordDeletedAdoptedDrawing(sidecarAfterAdopt, userAdoptedDrawing.id, 3000);
  const afterDeleteAdopted = buildVirtualAutoDrawings({
    concepts: [pdh, ob4hMitigated],
    replayTime: t3,
    sidecar: sidecarAfterAdopt,
    userDrawings: [],
  });
  assert.equal(
    afterDeleteAdopted.virtualDrawings.some((d) => extractConceptIdFromVirtualId(d.id) === obStableId),
    false,
    "Deleting an adopted drawing must tombstone its concept so it never resurrects",
  );

  // 4. ZERO LOOKAHEAD & DAY PREP PREFIX-EQUIVALENCE
  //    At t2 (10:00 ET), futureIfvg (confirmedAt = t3 = 10:30 ET) MUST NOT appear.
  const atT2WithFuture = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t2,
    sidecar: createEmptyAutoMarkSidecar(sessionId),
    userDrawings: [],
  });
  const atT2PrefixOnly = buildVirtualAutoDrawings({
    concepts: allConcepts.filter((c) => c.confirmedAt <= t2),
    replayTime: t2,
    sidecar: createEmptyAutoMarkSidecar(sessionId),
    userDrawings: [],
  });
  assert.deepEqual(
    atT2WithFuture.virtualDrawings.map((d) => d.id),
    atT2PrefixOnly.virtualDrawings.map((d) => d.id),
    "Virtual auto-marks at t2 must be identical with or without future concepts (zero lookahead)",
  );
  assert.equal(
    atT2WithFuture.virtualDrawings.some((d) => d.label === "IFVG"),
    false,
    "Future IFVG must not appear before its confirmedAt",
  );
  // Jumping forward to t3 reveals futureIfvg ("Day Prep")
  const atT3 = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t3,
    sidecar: createEmptyAutoMarkSidecar(sessionId),
    userDrawings: [],
  });
  assert.equal(
    atT3.virtualDrawings.some((d) => d.label === "IFVG"),
    true,
    "Jumping forward to t3 must include IFVG confirmed at t3",
  );
  // Rewinding from t3 back to t2 hides futureIfvg without deleting it
  const rewindToT2 = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t2,
    sidecar: createEmptyAutoMarkSidecar(sessionId),
    userDrawings: [],
  });
  assert.equal(
    rewindToT2.virtualDrawings.some((d) => d.label === "IFVG"),
    false,
    "Rewinding back to t2 must hide future IFVG",
  );

  // 5. PER-TYPE SWITCHES, CLEAR AUTO-MARKS (keeps adopted), RE-MARK ALL (clears deleted)
  let swSidecar = createEmptyAutoMarkSidecar(sessionId);
  swSidecar = recordAdoptedConcept(swSidecar, obStableId, userAdoptedDrawing.id, 100);
  swSidecar = recordDeletedConcept(swSidecar, fvgStableId, 200);
  swSidecar = setAutoMarkSwitch(swSidecar, "liquidity", false, 300);

  const liqOff = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t2,
    sidecar: swSidecar,
    userDrawings: [userAdoptedDrawing],
  });
  assert.equal(
    liqOff.virtualDrawings.some((d) => d.label === "PDH" || d.label === "PWC"),
    false,
    "Turning off Liquidity switch must hide virtual liquidity lines",
  );
  assert.equal(
    liqOff.virtualDrawings.some((d) => d.label === "RTH ORG"),
    true,
    "Turning off Liquidity switch must keep RTH ORG visible",
  );

  // Clear auto-marks hides all virtuals but keeps adopted drawings intact
  const cleared = clearAllVirtualAutoMarks(swSidecar, 400);
  const afterClear = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t2,
    sidecar: cleared,
    userDrawings: [userAdoptedDrawing],
  });
  assert.equal(afterClear.virtualDrawings.length, 0, "Clear auto-marks must hide all virtual items");
  assert.equal(
    cleared.adopted[obStableId],
    userAdoptedDrawing.id,
    "Clear auto-marks must NOT touch adopted drawings",
  );

  // Re-mark all clears deleted tombstones and restores virtual items
  const remarked = remarkAllAutoMarks(setAutoMarkSwitch(cleared, "liquidity", true, 500), 600);
  assert.deepEqual(remarked.deleted, [], "Re-mark all must clear deleted tombstones");
  assert.equal(remarked.cleared, false, "Re-mark all must un-clear virtual items");
  const afterRemark = buildVirtualAutoDrawings({
    concepts: allConcepts,
    replayTime: t2,
    sidecar: remarked,
    userDrawings: [userAdoptedDrawing],
  });
  assert.equal(
    afterRemark.virtualDrawings.some((d) => extractConceptIdFromVirtualId(d.id) === fvgStableId),
    true,
    "Re-mark all must restore previously deleted 1H BISI",
  );

  console.log("  ✓ auto-mark.test.ts passed");
}

runAutoMarkTests();
