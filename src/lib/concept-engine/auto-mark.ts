/* ------------------------------------------------------------------ */
/*  Auto-Marked Editable Tools — Virtual-Then-Adopt Engine            */
/*                                                                    */
/*  1. Auto-marked items are COMPUTED virtual DrawingObjects, never   */
/*     persisted until the trader touches them (move/resize/restyle). */
/*  2. Touching a virtual item ADOPTS it into normal v1 DrawingObject */
/*     storage and records `adopted[stableId] = drawingId` in the     */
/*     sidecar. The engine never overwrites adopted drawings.         */
/*  3. Deleting a virtual (or adopted) item records `stableId` in     */
/*     `sidecar.deleted` so it never returns on reload, rewind/fwd,   */
/*     density change, or Clean/All toggle until "Re-mark all".       */
/*  4. Sidecar holds ONLY IDs + per-type switches + cleared flag.     */
/*     Zero geometry is stored in the sidecar.                        */
/*  5. Zero lookahead: only concepts with confirmedAt <= replayTime   */
/*     are eligible; rewinding hides future items without deleting.   */
/* ------------------------------------------------------------------ */

import type { DrawingLineStyle, DrawingObject } from "@/lib/backtesting/types";
import {
  DEFAULT_CONCEPT_ENGINE_CONFIG,
  type CleanViewMode,
  type ConceptProfileId,
} from "./config";
import { getStableConceptId } from "./stable-id";
import type { ConceptObject, ConceptTimeframe, ConceptType } from "./types";

export const AUTO_MARK_VIRTUAL_PREFIX = "auto::";

export type AutoMarkSwitchKey =
  | "liquidity"
  | "orderBlocks"
  | "fvgs"
  | "fpfvg"
  | "rthOrg"
  | "ifvg";

export type AutoMarkSwitches = Record<AutoMarkSwitchKey, boolean>;

export const DEFAULT_AUTO_MARK_SWITCHES: AutoMarkSwitches = {
  liquidity: true,
  orderBlocks: true,
  fvgs: true,
  fpfvg: true,
  rthOrg: true,
  ifvg: true,
};

/**
 * Per-session sidecar stored in Drive (primary) and localStorage (cache).
 * Holds ONLY IDs + per-type switches + cleared flag. NEVER holds geometry.
 */
export interface AutoMarkSidecar {
  sessionId: string;
  version: number;
  /** stableConceptId -> user DrawingObject.id in v1 store */
  adopted: Record<string, string>;
  /** stableConceptIds explicitly deleted by the trader (tombstones) */
  deleted: string[];
  /** Per-type auto-marking switches */
  switches: AutoMarkSwitches;
  /** When true ("Clear auto-marks"), all virtual items are hidden; adopted drawings stay untouched */
  cleared: boolean;
  updatedAt: number;
}

export interface AutoDrawingRenderMeta {
  stableConceptId: string;
  conceptId: string;
  conceptType: ConceptType;
  timeframe: ConceptTimeframe;
  isVirtual: boolean;
  /** CE / Mean Threshold price for dotted midline inside rectangle */
  midpoint?: number;
  /** RTH ORG exact fib ratios (0, 0.25, 0.5 CE, 0.75, 1) */
  rthOrgFibs?: readonly number[];
  /** Quiet badge for adopted drawings whose underlying concept later changed state */
  invalidationBadge?: string | null;
  /** Swept / mitigated / inverted visual fade for virtual items */
  faded?: boolean;
}

export interface BuildVirtualAutoDrawingsResult {
  virtualDrawings: DrawingObject[];
  /** Concept IDs (c.id) that are represented by virtual drawings, adopted drawings, or deleted tombstones */
  handledConceptIds: Set<string>;
  /** Render metadata keyed by DrawingObject.id (both virtual `auto::...` and adopted user IDs) */
  metaByDrawingId: Map<string, AutoDrawingRenderMeta>;
  /** Map from DrawingObject.id (virtual or adopted) -> live ConceptObject for Click-to-Learn */
  conceptByDrawingId: Map<string, ConceptObject>;
}

const HTF_SET = new Set<ConceptTimeframe>(["1W", "1D", "4h", "1h"]);

const AUTO_LIQUIDITY_TYPES = new Set<ConceptType>([
  "pdh",
  "pdl",
  "pwh",
  "pwl",
  "pwc",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "lookback_high",
  "lookback_low",
  "eqh",
  "eql",
]);

const AUTO_OB_TYPES = new Set<ConceptType>([
  "order_block",
  "mitigation_block",
  "breaker_block",
  "suspension_block",
]);

const AUTO_FVG_TYPES = new Set<ConceptType>([
  "bisi",
  "sibi",
  "volume_imbalance",
  "liquidity_void",
]);

export function createEmptyAutoMarkSidecar(sessionId: string): AutoMarkSidecar {
  return {
    sessionId,
    version: 1,
    adopted: {},
    deleted: [],
    switches: { ...DEFAULT_AUTO_MARK_SWITCHES },
    cleared: false,
    updatedAt: 0,
  };
}

export function isVirtualAutoDrawingId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith(AUTO_MARK_VIRTUAL_PREFIX);
}

export function makeVirtualAutoDrawingId(stableConceptId: string): string {
  return `${AUTO_MARK_VIRTUAL_PREFIX}${stableConceptId}`;
}

export function extractConceptIdFromVirtualId(id: string): string | null {
  if (!isVirtualAutoDrawingId(id)) return null;
  return id.slice(AUTO_MARK_VIRTUAL_PREFIX.length);
}

/**
 * Classifies whether a concept is eligible for auto-marking and which per-type switch governs it.
 * Returns null for non-auto-marked concepts (e.g. SMT lines, MSS, session time bands, LTF 1m/5m OBs/FVGs).
 */
export function getAutoMarkSwitchKey(c: ConceptObject): AutoMarkSwitchKey | null {
  if (AUTO_LIQUIDITY_TYPES.has(c.type)) return "liquidity";
  if (c.type === "rth_org_gap") return "rthOrg";
  if (c.type === "fpfvg") {
    return c.qualified === false ? null : "fpfvg";
  }
  if (c.type === "ifvg") return "ifvg";
  if (AUTO_OB_TYPES.has(c.type)) {
    // Daily Suspension Block is always HTF; OB/Mitigation/Breaker auto-marked for Weekly/Daily/4H/1H
    return HTF_SET.has(c.timeframe) ? "orderBlocks" : null;
  }
  if (AUTO_FVG_TYPES.has(c.type)) {
    return HTF_SET.has(c.timeframe) ? "fvgs" : null;
  }
  return null;
}

/** Calm, consistent color family per concept type & direction. */
function colorForAutoConcept(c: ConceptObject): string {
  if (c.type === "rth_org_gap" || c.type === "fpfvg" || c.type === "breaker_block") {
    return "#D97706"; // warm amber
  }
  if (c.type === "suspension_block") {
    return "#7C3AED"; // calm violet
  }
  if (c.type === "volume_imbalance" || c.type === "liquidity_void") {
    return "#0284C7"; // calm cyan/sky
  }
  if (c.type === "pdh" || c.type === "pwh" || c.type === "ny_high" || c.type === "session_high" || c.type === "lookback_high" || c.type === "eqh") {
    return "#E11D48"; // muted crimson for buy-side / highs
  }
  if (c.type === "pdl" || c.type === "pwl" || c.type === "ny_low" || c.type === "session_low" || c.type === "lookback_low" || c.type === "eql") {
    return "#059669"; // muted emerald for sell-side / lows
  }
  if (c.type === "pwc") {
    return "#64748B"; // slate neutral
  }
  if (c.direction === "bullish") return "#059669";
  if (c.direction === "bearish") return "#E11D48";
  return "#64748B";
}

function lineWidthForTf(tf: ConceptTimeframe, swept: boolean): number {
  if (swept) return 0.85;
  switch (tf) {
    case "1W":
    case "1D":
      return 1.4;
    case "4h":
      return 1.15;
    case "1h":
      return 1.0;
    default:
      return 0.85;
  }
}

function fillOpacityForTf(tf: ConceptTimeframe, swept: boolean): number {
  if (swept) return 0.02;
  switch (tf) {
    case "1W":
    case "1D":
      return 0.06;
    case "4h":
      return 0.05;
    case "1h":
      return 0.045;
    default:
      return 0.04;
  }
}

function computeQuietBadge(
  liveConcept: ConceptObject | undefined,
  allConcepts: readonly ConceptObject[],
  replayTime: number,
): string | null {
  if (!liveConcept || liveConcept.confirmedAt > replayTime) return null;
  if (liveConcept.status === "inverted") return "Inverted";
  if (liveConcept.status === "swept") return "Swept";
  if (liveConcept.status === "mitigated") return "Mitigated";
  if (liveConcept.status === "expired") return "Expired";
  // Check if an IFVG was created from this concept at or before replayTime
  if (
    allConcepts.some(
      (x) =>
        x.type === "ifvg" &&
        x.confirmedAt <= replayTime &&
        x.originConceptId === liveConcept.id,
    )
  ) {
    return "Inverted";
  }
  return null;
}

/**
 * Purely builds virtual editable DrawingObjects from engine concepts at `replayTime`.
 * Enforces zero lookahead, per-type switches, deleted tombstones, and adopted-drawing ownership.
 */
export function buildVirtualAutoDrawings(params: {
  concepts: readonly ConceptObject[];
  allConcepts?: readonly ConceptObject[];
  replayTime: number;
  sidecar: AutoMarkSidecar;
  userDrawings: readonly DrawingObject[];
  profile?: ConceptProfileId;
  viewMode?: CleanViewMode;
  barSec?: number;
}): BuildVirtualAutoDrawingsResult {
  const {
    concepts,
    allConcepts = concepts,
    replayTime,
    sidecar,
    userDrawings,
    barSec = 60,
  } = params;

  const virtualDrawings: DrawingObject[] = [];
  const handledConceptIds = new Set<string>();
  const metaByDrawingId = new Map<string, AutoDrawingRenderMeta>();
  const conceptByDrawingId = new Map<string, ConceptObject>();

  const deletedSet = new Set(sidecar.deleted);
  const userDrawingIds = new Set(userDrawings.map((d) => d.id));

  // Index all visible/known concepts by stableConceptId for adopted badge lookup
  const liveByStableId = new Map<string, ConceptObject>();
  for (const c of allConcepts) {
    if (c.confirmedAt > replayTime) continue;
    const sid = getStableConceptId(c);
    if (!liveByStableId.has(sid)) liveByStableId.set(sid, c);
  }

  // Attach quiet invalidation badges & Click-to-Learn links for adopted user drawings
  for (const [stableId, drawingId] of Object.entries(sidecar.adopted)) {
    if (!userDrawingIds.has(drawingId)) continue;
    const live = liveByStableId.get(stableId);
    if (!live) continue;
    handledConceptIds.add(live.id);
    conceptByDrawingId.set(drawingId, live);
    const badge = computeQuietBadge(live, allConcepts, replayTime);
    metaByDrawingId.set(drawingId, {
      stableConceptId: stableId,
      conceptId: live.id,
      conceptType: live.type,
      timeframe: live.timeframe,
      isVirtual: false,
      invalidationBadge: badge,
    });
  }

  const seenStableIds = new Set<string>();

  for (const c of concepts) {
    // Hard zero-lookahead guard
    if (c.confirmedAt > replayTime) continue;

    const switchKey = getAutoMarkSwitchKey(c);
    if (!switchKey) continue;

    const stableId = getStableConceptId(c);
    if (seenStableIds.has(stableId)) {
      handledConceptIds.add(c.id);
      continue;
    }
    seenStableIds.add(stableId);

    // Tombstoned by trader -> suppress both virtual drawing AND background overlay
    if (deletedSet.has(stableId)) {
      handledConceptIds.add(c.id);
      continue;
    }

    // Adopted by trader -> user's real drawing owns it; suppress virtual + background overlay
    const adoptedDrawingId = sidecar.adopted[stableId];
    if (adoptedDrawingId && userDrawingIds.has(adoptedDrawingId)) {
      handledConceptIds.add(c.id);
      continue;
    }

    // Per-type switch OFF or "Clear auto-marks" active -> suppress virtual + background overlay
    if (sidecar.cleared || !sidecar.switches[switchKey]) {
      handledConceptIds.add(c.id);
      continue;
    }

    const virtualId = makeVirtualAutoDrawingId(stableId);
    const isSwept =
      c.status === "swept" ||
      c.status === "mitigated" ||
      c.status === "inverted" ||
      c.status === "expired";
    const color = colorForAutoConcept(c);
    const lineStyle: DrawingLineStyle = isSwept
      ? "dashed"
      : c.type === "ifvg" || c.type === "liquidity_void"
        ? "dashed"
        : "solid";

    const isLine = AUTO_LIQUIDITY_TYPES.has(c.type);
    const rightTime = Math.max(
      c.startTime + Math.max(60, barSec * 4),
      c.endTime !== null ? Math.min(c.endTime, replayTime) : replayTime + Math.max(60, barSec * 6),
    );

    const drawing: DrawingObject = isLine
      ? {
          id: virtualId,
          type: "horizontal-ray",
          points: [{ time: c.startTime, price: c.high }],
          color,
          lineWidth: lineWidthForTf(c.timeframe, isSwept),
          lineStyle,
          label: c.label,
        }
      : {
          id: virtualId,
          type: "rectangle",
          points: [
            { time: c.startTime, price: c.high },
            { time: rightTime, price: c.low },
          ],
          color,
          lineWidth: lineWidthForTf(c.timeframe, isSwept),
          lineStyle,
          fillOpacity: fillOpacityForTf(c.timeframe, isSwept),
          label: c.label,
        };

    virtualDrawings.push(drawing);
    handledConceptIds.add(c.id);
    conceptByDrawingId.set(virtualId, c);
    metaByDrawingId.set(virtualId, {
      stableConceptId: stableId,
      conceptId: c.id,
      conceptType: c.type,
      timeframe: c.timeframe,
      isVirtual: true,
      midpoint: c.midpoint,
      rthOrgFibs:
        c.type === "rth_org_gap"
          ? DEFAULT_CONCEPT_ENGINE_CONFIG.importance.rthOrgFibLevels
          : undefined,
      faded: isSwept,
    });
  }

  return {
    virtualDrawings,
    handledConceptIds,
    metaByDrawingId,
    conceptByDrawingId,
  };
}

/**
 * Pure sidecar mutation helpers (never mutate input sidecar).
 */
export function recordAdoptedConcept(
  sidecar: AutoMarkSidecar,
  stableConceptId: string,
  drawingId: string,
  now = Date.now(),
): AutoMarkSidecar {
  const nextDeleted = sidecar.deleted.filter((id) => id !== stableConceptId);
  return {
    ...sidecar,
    version: sidecar.version + 1,
    adopted: { ...sidecar.adopted, [stableConceptId]: drawingId },
    deleted: nextDeleted,
    updatedAt: now,
  };
}

export function recordDeletedConcept(
  sidecar: AutoMarkSidecar,
  stableConceptId: string,
  now = Date.now(),
): AutoMarkSidecar {
  const nextAdopted = { ...sidecar.adopted };
  delete nextAdopted[stableConceptId];
  const nextDeleted = sidecar.deleted.includes(stableConceptId)
    ? sidecar.deleted
    : [...sidecar.deleted, stableConceptId];
  return {
    ...sidecar,
    version: sidecar.version + 1,
    adopted: nextAdopted,
    deleted: nextDeleted,
    updatedAt: now,
  };
}

export function recordDeletedAdoptedDrawing(
  sidecar: AutoMarkSidecar,
  drawingId: string,
  now = Date.now(),
): AutoMarkSidecar {
  const entry = Object.entries(sidecar.adopted).find(([, dId]) => dId === drawingId);
  if (!entry) return sidecar;
  return recordDeletedConcept(sidecar, entry[0], now);
}

export function setAutoMarkSwitch(
  sidecar: AutoMarkSidecar,
  key: AutoMarkSwitchKey,
  enabled: boolean,
  now = Date.now(),
): AutoMarkSidecar {
  return {
    ...sidecar,
    version: sidecar.version + 1,
    switches: { ...sidecar.switches, [key]: enabled },
    cleared: enabled ? false : sidecar.cleared,
    updatedAt: now,
  };
}

export function remarkAllAutoMarks(
  sidecar: AutoMarkSidecar,
  now = Date.now(),
): AutoMarkSidecar {
  return {
    ...sidecar,
    version: sidecar.version + 1,
    deleted: [],
    cleared: false,
    updatedAt: now,
  };
}

export function clearAllVirtualAutoMarks(
  sidecar: AutoMarkSidecar,
  now = Date.now(),
): AutoMarkSidecar {
  return {
    ...sidecar,
    version: sidecar.version + 1,
    cleared: true,
    updatedAt: now,
  };
}

/* ------------------------------------------------------------------ */
/*  Per-Session localStorage Persistence                              */
/* ------------------------------------------------------------------ */

const STORAGE_PREFIX = "edgebook:auto-mark:";

export function autoMarkStorageKey(sessionId: string): string {
  return `${STORAGE_PREFIX}${sessionId}`;
}

export function sanitizeAutoMarkSidecar(
  sessionId: string,
  raw: unknown,
): AutoMarkSidecar {
  if (!raw || typeof raw !== "object") return createEmptyAutoMarkSidecar(sessionId);
  const p = raw as Partial<AutoMarkSidecar>;
  const adopted: Record<string, string> = {};
  if (p.adopted && typeof p.adopted === "object") {
    for (const [k, v] of Object.entries(p.adopted)) {
      if (typeof k === "string" && typeof v === "string") adopted[k] = v;
    }
  }
  const deleted = Array.isArray(p.deleted)
    ? Array.from(new Set(p.deleted.filter((x): x is string => typeof x === "string")))
    : [];
  const switches: AutoMarkSwitches = {
    ...DEFAULT_AUTO_MARK_SWITCHES,
    ...(p.switches && typeof p.switches === "object"
      ? {
          liquidity: typeof p.switches.liquidity === "boolean" ? p.switches.liquidity : true,
          orderBlocks: typeof p.switches.orderBlocks === "boolean" ? p.switches.orderBlocks : true,
          fvgs: typeof p.switches.fvgs === "boolean" ? p.switches.fvgs : true,
          fpfvg: typeof p.switches.fpfvg === "boolean" ? p.switches.fpfvg : true,
          rthOrg: typeof p.switches.rthOrg === "boolean" ? p.switches.rthOrg : true,
          ifvg: typeof p.switches.ifvg === "boolean" ? p.switches.ifvg : true,
        }
      : {}),
  };
  return {
    sessionId,
    version: typeof p.version === "number" ? p.version : 1,
    adopted,
    deleted,
    switches,
    cleared: Boolean(p.cleared),
    updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0,
  };
}

export function loadAutoMarkSidecar(
  sessionId: string,
  storage?: Pick<Storage, "getItem"> | null,
): AutoMarkSidecar {
  if (!sessionId) return createEmptyAutoMarkSidecar("");
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return createEmptyAutoMarkSidecar(sessionId);
  try {
    const raw = store.getItem(autoMarkStorageKey(sessionId));
    if (!raw) return createEmptyAutoMarkSidecar(sessionId);
    return sanitizeAutoMarkSidecar(sessionId, JSON.parse(raw));
  } catch {
    return createEmptyAutoMarkSidecar(sessionId);
  }
}

export function saveAutoMarkSidecar(
  sidecar: AutoMarkSidecar,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  if (!sidecar.sessionId) return;
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(autoMarkStorageKey(sidecar.sessionId), JSON.stringify(sidecar));
  } catch {
    /* ignore quota errors */
  }
}
