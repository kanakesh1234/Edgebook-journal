import type { JournalEntry } from "./types";

/* ------------------------------------------------------------------ */
/*  Execution Memory Layer — canonical per-trade & cross-trade model   */
/*  Normalizes extension v3 telemetry + legacy stop/partial records    */
/*  into one structured memory object, all times in America/New_York.  */
/* ------------------------------------------------------------------ */

const NY_TIME_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  hour12: true,
});

const NY_TIME_SHORT_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

export function formatNyTimeWithSec(tsMs: number | null | undefined): string | null {
  if (typeof tsMs !== "number" || !Number.isFinite(tsMs) || tsMs <= 0) return null;
  try {
    return `${NY_TIME_FMT.format(new Date(tsMs))} NY`;
  } catch {
    return null;
  }
}

export function formatNyTimeShort(tsMs: number | null | undefined): string | null {
  if (typeof tsMs !== "number" || !Number.isFinite(tsMs) || tsMs <= 0) return null;
  try {
    return `${NY_TIME_SHORT_FMT.format(new Date(tsMs))} NY`;
  } catch {
    return null;
  }
}

export function formatDurationMs(ms: number | null | undefined): string {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return "—";
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m < 60) return s > 0 ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
}

export function formatTagLabel(tag: string): string {
  return tag
    .toLowerCase()
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function avgOrNull(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export type SlPositionBand = "BEYOND_ENTRY" | "AT_BREAK_EVEN" | "IN_PROFIT" | "CANCELLED";

export interface NormalizedSlMove {
  index: number;
  label: string;
  fromPrice: number | null;
  toPrice: number | null;
  cancelled: boolean;
  tsMs: number | null;
  nyTime: string | null;
  timeSinceEntryMs: number | null;
  timeGapSincePrevMs: number | null;
  trailed: boolean;
  widened: boolean;
  positionBand: SlPositionBand;
  lockedR: number;
  lockedPoints: number;
  lockedDollars: number;
  distancePoints: number | null;
  distanceSignedPoints: number | null;
  distanceDollars: number | null;
  distanceR: number | null;
  rProgressAtMove: number | null;
  progressTowardTpPct: number | null;
  marketPrice: number | null;
  rawStepCount: number;
  dragDurationMs: number;
}

export interface NormalizedTpMove {
  index: number;
  label: string;
  fromPrice: number | null;
  toPrice: number | null;
  cancelled: boolean;
  tsMs: number | null;
  nyTime: string | null;
  timeSinceEntryMs: number | null;
  timeGapSincePrevMs: number | null;
  distancePoints: number | null;
  rawStepCount: number;
  dragDurationMs: number;
}

export interface NormalizedPartial {
  partialNumber: number;
  label: string;
  price: number;
  qty: number;
  pnl: number | null;
  fees: number;
  points: number | null;
  rAtTime: number | null;
  pctOfPositionClosed: number | null;
  tsMs: number | null;
  nyTime: string | null;
  timeSinceEntryMs: number | null;
  timeGapSincePrevMs: number | null;
  classification: "PLANNED" | "FEAR" | "NEUTRAL";
  classificationLabel: string;
  classificationEvidence: string | null;
  runnerComparison: {
    runnerExitPrice: number;
    runnerDiffPoints: number;
    runnerDiffDollars: number;
    runnerDiffR: number | null;
    summary: string;
  } | null;
}

export interface NormalizedScaleIn {
  scaleInNumber: number;
  label: string;
  price: number;
  qty: number;
  avgEntryAfter: number | null;
  marketPrice: number | null;
  unrealizedPointsAtAdd: number | null;
  rAtTime: number | null;
  inProfitAtAdd: boolean;
  slAtOrBeyondBeAtAdd: boolean;
  classification: "CONVICTION" | "AVERAGING_RISK";
  classificationLabel: string;
  tsMs: number | null;
  nyTime: string | null;
  timeSinceEntryMs: number | null;
  timeGapSincePrevMs: number | null;
}

export interface ExecutionTimelineEvent {
  id: string;
  kind: "entry" | "sl" | "tp" | "partial" | "scale-in" | "exit";
  title: string;
  detail: string;
  tone: "profit" | "loss" | "gold" | "neutral";
  tsMs: number | null;
  nyTime: string | null;
  timeSinceEntryMs: number | null;
  timeGapSincePrevActionMs: number | null;
}

export interface TradeExecutionMemory {
  hasMemory: boolean;
  capturedAutomatically: boolean;
  platform: string | null;
  rawSymbol: string | null;
  pointValue: number | null;
  entryTimeMs: number | null;
  exitTimeMs: number | null;
  entryTimeNy: string | null;
  exitTimeNy: string | null;
  exitReason: "SL" | "TP" | "MANUAL" | null;

  initialEntry: number | null;
  averageEntry: number | null;
  initialQty: number | null;
  totalQty: number | null;
  initialSl: number | null;
  finalSl: number | null;
  initialTp: number | null;
  finalTp: number | null;
  initialRiskPoints: number | null;
  initialRiskMoney: number | null;
  plannedRR: number | null;
  grossPnl: number | null;
  fees: number | null;
  netPnl: number;
  rMultiple: number | null;

  slMoves: NormalizedSlMove[];
  tpMoves: NormalizedTpMove[];
  partials: NormalizedPartial[];
  scaleIns: NormalizedScaleIn[];

  slStats: {
    count: number;
    trailedCount: number;
    widenedCount: number;
    breakevenCount: number;
    profitLockedCount: number;
    cancelledCount: number;
    avgGapMs: number | null;
    minGapMs: number | null;
    maxGapMs: number | null;
    firstMoveAfterMs: number | null;
  };
  tpStats: {
    count: number;
    avgGapMs: number | null;
    firstMoveAfterMs: number | null;
  };
  partialStats: {
    count: number;
    totalQty: number;
    totalPnl: number;
    plannedCount: number;
    fearCount: number;
    neutralCount: number;
    firstPartialAfterMs: number | null;
    remainderQty: number | null;
    remainderPnl: number | null;
  };
  scaleInStats: {
    count: number;
    totalAddedQty: number;
    convictionCount: number;
    averagingRiskCount: number;
  };

  timing: {
    timeInTradeMs: number | null;
    timeToFirstSlMoveMs: number | null;
    timeToFirstPartialMs: number | null;
    timeInProfitMs: number | null;
    timeInDrawdownMs: number | null;
    timeAtFlatMs: number | null;
    timeInProfitPct: number | null;
    timeFromMfeToExitMs: number | null;
    msSinceMae: number | null;
    avgActionGapMs: number | null;
  };

  excursion: {
    mfePoints: number | null;
    mfeMoney: number | null;
    mfePrice: number | null;
    maePoints: number | null;
    maeMoney: number | null;
    maePrice: number | null;
    captureEfficiencyPct: number | null;
    givebackMoney: number | null;
    capturedPlannedMovePct: number | null;
  };

  psychology: {
    verdict: string | null;
    disciplineScore: number | null;
    tooShort: boolean;
    chokedTrade: boolean;
    ruleBroken: boolean;
    tags: string[];
    reasons: string[];
    factors: Array<{ label: string; delta: number; detail: string }>;
    factualItems: Array<{ label: string; detail: string; tone?: string }>;
    narrative: string | null;
  };

  reconciliation: {
    status: string | null;
    autoCorrected: boolean;
    matchedCount: number;
  };

  timeline: ExecutionTimelineEvent[];
}

function bandFromLegacy(pos: string | undefined, widened: boolean): SlPositionBand {
  if (pos === "cancelled") return "CANCELLED";
  if (pos === "profit_locked") return "IN_PROFIT";
  if (pos === "breakeven") return "AT_BREAK_EVEN";
  if (widened) return "BEYOND_ENTRY";
  return "BEYOND_ENTRY";
}

/**
 * Extract the unified Execution Memory record from any JournalEntry.
 * Preserves 100% of v3 extension telemetry and falls back cleanly to legacy
 * stopAdjustments / partialExits when present.
 */
export function extractExecutionMemory(entry: JournalEntry): TradeExecutionMemory {
  const exec = entry.execution;
  const cs = entry.captureSource;
  const psy = entry.psychology;
  const rec = entry.reconciliation;

  const entryTimeMs =
    typeof cs?.entryTimeMs === "number" && Number.isFinite(cs.entryTimeMs)
      ? cs.entryTimeMs
      : exec?.entries?.[0]?.tsMs ?? null;
  const exitTimeMs =
    typeof cs?.exitTimeMs === "number" && Number.isFinite(cs.exitTimeMs)
      ? cs.exitTimeMs
      : entryTimeMs != null && typeof exec?.timing?.timeInTradeMs === "number"
        ? entryTimeMs + exec.timing.timeInTradeMs
        : null;

  const pointValue = cs?.pointValue ?? null;
  const sign = entry.direction === "short" ? -1 : 1;
  const initialRiskPoints = exec?.riskPlan?.initialRiskPoints ?? null;
  const avgEntry = exec?.averageEntry ?? entry.entryPrice ?? null;
  const totalQty = exec?.totalQuantity ?? entry.quantity ?? entry.size ?? null;

  // 1. SL Modifications
  const slMoves: NormalizedSlMove[] = [];
  if (exec && Array.isArray(exec.slModifications) && exec.slModifications.length > 0) {
    let prevTs: number | null = null;
    exec.slModifications.forEach((m, i) => {
      const tsMs = typeof m.commitTime === "number" ? m.commitTime : typeof m.tsMs === "number" ? m.tsMs : null;
      const fromPrice = m.fromPrice !== undefined ? m.fromPrice : m.oldPrice ?? null;
      const toPrice = m.toPrice !== undefined ? m.toPrice : m.newPrice ?? null;
      const timeSinceEntryMs =
        typeof m.timeSinceEntryMs === "number"
          ? m.timeSinceEntryMs
          : tsMs != null && entryTimeMs != null
            ? Math.max(0, tsMs - entryTimeMs)
            : null;
      const timeGapSincePrevMs =
        typeof m.timeGapSincePrevMs === "number"
          ? m.timeGapSincePrevMs
          : tsMs != null && prevTs != null
            ? Math.max(0, tsMs - prevTs)
            : null;
      if (tsMs != null) prevTs = tsMs;

      const distPts =
        typeof m.distancePoints === "number"
          ? m.distancePoints
          : fromPrice != null && toPrice != null
            ? round4(Math.abs(toPrice - fromPrice))
            : null;
      const distSignedPts =
        typeof m.distanceSignedPoints === "number"
          ? m.distanceSignedPoints
          : fromPrice != null && toPrice != null
            ? round4((toPrice - fromPrice) * sign)
            : null;
      const distDollars =
        typeof m.distanceDollars === "number"
          ? m.distanceDollars
          : distPts != null && pointValue != null && totalQty != null
            ? round2(distPts * totalQty * pointValue)
            : null;
      const distR =
        m.distanceR !== undefined
          ? m.distanceR
          : distPts != null && initialRiskPoints != null && initialRiskPoints > 0
            ? round2(distPts / initialRiskPoints)
            : null;

      slMoves.push({
        index: i + 1,
        label: `SL ${i + 1}`,
        fromPrice,
        toPrice,
        cancelled: Boolean(m.cancelled || toPrice == null),
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs,
        timeGapSincePrevMs,
        trailed: Boolean(m.trailed),
        widened: Boolean(m.widened),
        positionBand: m.positionBand ?? bandFromLegacy(m.positionRelativeToEntry, Boolean(m.widened)),
        lockedR: typeof m.lockedR === "number" ? m.lockedR : 0,
        lockedPoints: typeof m.lockedPoints === "number" ? m.lockedPoints : 0,
        lockedDollars: typeof m.lockedDollars === "number" ? m.lockedDollars : 0,
        distancePoints: distPts,
        distanceSignedPoints: distSignedPts,
        distanceDollars: distDollars,
        distanceR: distR,
        rProgressAtMove: m.rProgressAtMove ?? null,
        progressTowardTpPct: m.progressTowardTpPct ?? null,
        marketPrice: m.marketPrice ?? null,
        rawStepCount: typeof m.rawStepCount === "number" ? m.rawStepCount : 1,
        dragDurationMs: typeof m.dragDuration === "number" ? m.dragDuration : 0,
      });
    });
  } else if (Array.isArray(entry.stopAdjustments)) {
    const legacySl = entry.stopAdjustments.filter((s) => s.kind === "sl" && s.move !== "initial");
    let prevTs: number | null = null;
    legacySl.forEach((s, i) => {
      const tsMs = typeof s.at === "number" ? s.at : null;
      const timeGapSincePrevMs = tsMs != null && prevTs != null ? Math.max(0, tsMs - prevTs) : null;
      if (tsMs != null) prevTs = tsMs;
      const widened = s.move === "widen";
      const trailed = s.move === "trail" || s.move === "breakeven" || s.move === "tighten";
      const distPts = s.fromPrice != null ? round4(Math.abs(s.toPrice - s.fromPrice)) : null;
      slMoves.push({
        index: i + 1,
        label: s.label || `SL ${i + 1}`,
        fromPrice: s.fromPrice,
        toPrice: s.toPrice,
        cancelled: false,
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs: tsMs != null && entryTimeMs != null ? Math.max(0, tsMs - entryTimeMs) : null,
        timeGapSincePrevMs,
        trailed,
        widened,
        positionBand: s.move === "breakeven" ? "AT_BREAK_EVEN" : trailed ? "IN_PROFIT" : "BEYOND_ENTRY",
        lockedR: 0,
        lockedPoints: 0,
        lockedDollars: 0,
        distancePoints: distPts,
        distanceSignedPoints: s.fromPrice != null ? round4((s.toPrice - s.fromPrice) * sign) : null,
        distanceDollars: null,
        distanceR: null,
        rProgressAtMove: null,
        progressTowardTpPct: null,
        marketPrice: null,
        rawStepCount: 1,
        dragDurationMs: 0,
      });
    });
  }

  // 2. TP Modifications
  const tpMoves: NormalizedTpMove[] = [];
  if (exec && Array.isArray(exec.tpModifications) && exec.tpModifications.length > 0) {
    let prevTs: number | null = null;
    exec.tpModifications.forEach((m, i) => {
      const tsMs = typeof m.commitTime === "number" ? m.commitTime : typeof m.tsMs === "number" ? m.tsMs : null;
      const fromPrice = m.fromPrice !== undefined ? m.fromPrice : m.oldPrice ?? null;
      const toPrice = m.toPrice !== undefined ? m.toPrice : m.newPrice ?? null;
      const timeGapSincePrevMs =
        typeof m.timeGapSincePrevMs === "number"
          ? m.timeGapSincePrevMs
          : tsMs != null && prevTs != null
            ? Math.max(0, tsMs - prevTs)
            : null;
      if (tsMs != null) prevTs = tsMs;
      tpMoves.push({
        index: i + 1,
        label: `TP ${i + 1}`,
        fromPrice,
        toPrice,
        cancelled: Boolean(m.cancelled || toPrice == null),
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs:
          typeof m.timeSinceEntryMs === "number"
            ? m.timeSinceEntryMs
            : tsMs != null && entryTimeMs != null
              ? Math.max(0, tsMs - entryTimeMs)
              : null,
        timeGapSincePrevMs,
        distancePoints:
          typeof m.distancePoints === "number"
            ? m.distancePoints
            : fromPrice != null && toPrice != null
              ? round4(Math.abs(toPrice - fromPrice))
              : null,
        rawStepCount: typeof m.rawStepCount === "number" ? m.rawStepCount : 1,
        dragDurationMs: typeof m.dragDuration === "number" ? m.dragDuration : 0,
      });
    });
  } else if (Array.isArray(entry.stopAdjustments)) {
    const legacyTp = entry.stopAdjustments.filter((s) => s.kind === "tp" && s.move !== "initial");
    let prevTs: number | null = null;
    legacyTp.forEach((s, i) => {
      const tsMs = typeof s.at === "number" ? s.at : null;
      const timeGapSincePrevMs = tsMs != null && prevTs != null ? Math.max(0, tsMs - prevTs) : null;
      if (tsMs != null) prevTs = tsMs;
      tpMoves.push({
        index: i + 1,
        label: s.label || `TP ${i + 1}`,
        fromPrice: s.fromPrice,
        toPrice: s.toPrice,
        cancelled: false,
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs: tsMs != null && entryTimeMs != null ? Math.max(0, tsMs - entryTimeMs) : null,
        timeGapSincePrevMs,
        distancePoints: s.fromPrice != null ? round4(Math.abs(s.toPrice - s.fromPrice)) : null,
        rawStepCount: 1,
        dragDurationMs: 0,
      });
    });
  }

  // 3. Partials
  const initialRiskMoneyVal = exec?.riskPlan?.initialRiskMoney ?? null;
  const partials: NormalizedPartial[] = [];
  if (exec && Array.isArray(exec.partials) && exec.partials.length > 0) {
    let prevTs: number | null = null;
    exec.partials.forEach((p, i) => {
      const tsMs = typeof p.tsMs === "number" ? p.tsMs : null;
      const timeGapSincePrevMs = tsMs != null && prevTs != null ? Math.max(0, tsMs - prevTs) : null;
      if (tsMs != null) prevTs = tsMs;
      const cls = p.classification ?? (p.plannedLevel || p.atKeyLevel ? "PLANNED" : "NEUTRAL");
      const pts = typeof p.points === "number" ? p.points : avgEntry != null ? round4((p.price - avgEntry) * sign) : null;
      const pnlVal = typeof p.pnl === "number" ? p.pnl : null;
      const computedR =
        p.rAtTime != null
          ? p.rAtTime
          : pts != null && initialRiskPoints != null && initialRiskPoints > 0
            ? round2(pts / initialRiskPoints)
            : pnlVal != null && initialRiskMoneyVal != null && initialRiskMoneyVal > 0
              ? round2(pnlVal / initialRiskMoneyVal)
              : null;
      partials.push({
        partialNumber: p.partialNumber ?? i + 1,
        label: p.label ?? `Partial ${p.partialNumber ?? i + 1}`,
        price: p.price,
        qty: p.qty,
        pnl: pnlVal,
        fees: typeof p.fees === "number" ? p.fees : 0,
        points: pts,
        rAtTime: computedR,
        pctOfPositionClosed: p.pctOfPositionClosed ?? null,
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs:
          typeof p.timeSinceEntryMs === "number"
            ? p.timeSinceEntryMs
            : tsMs != null && entryTimeMs != null
              ? Math.max(0, tsMs - entryTimeMs)
              : null,
        timeGapSincePrevMs,
        classification: cls,
        classificationLabel:
          p.classificationLabel ??
          (cls === "PLANNED" ? "Planned Partial" : cls === "FEAR" ? "Fear Partial" : "Neutral Partial"),
        classificationEvidence: p.classificationEvidence ?? null,
        runnerComparison: p.runnerComparison ?? null,
      });
    });
  } else if (Array.isArray(entry.partialExits) && entry.partialExits.length > 0) {
    let prevTs: number | null = null;
    entry.partialExits.forEach((p, i) => {
      const tsMs = typeof p.at === "number" ? p.at : null;
      const timeGapSincePrevMs = tsMs != null && prevTs != null ? Math.max(0, tsMs - prevTs) : null;
      if (tsMs != null) prevTs = tsMs;
      partials.push({
        partialNumber: i + 1,
        label: `Partial ${i + 1}`,
        price: p.price,
        qty: p.qty,
        pnl: p.pnl ?? null,
        fees: 0,
        points: avgEntry != null ? round4((p.price - avgEntry) * sign) : null,
        rAtTime: null,
        pctOfPositionClosed: totalQty && totalQty > 0 ? round2((p.qty / totalQty) * 100) : null,
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs: tsMs != null && entryTimeMs != null ? Math.max(0, tsMs - entryTimeMs) : null,
        timeGapSincePrevMs,
        classification: "NEUTRAL",
        classificationLabel: "Partial Exit",
        classificationEvidence: null,
        runnerComparison: null,
      });
    });
  }

  // 4. Scale-Ins (Quantity Adding)
  const scaleIns: NormalizedScaleIn[] = [];
  if (exec && Array.isArray(exec.scaleIns) && exec.scaleIns.length > 0) {
    let prevTs: number | null = null;
    let runningQty = exec.entries?.[0]?.qty ?? (totalQty != null ? Math.max(1, totalQty - exec.scaleIns.reduce((sum, x) => sum + x.qty, 0)) : 1);
    let runningAvg = exec.initialEntryPrice ?? avgEntry ?? null;
    exec.scaleIns.forEach((s, i) => {
      const tsMs = typeof s.tsMs === "number" ? s.tsMs : null;
      const timeGapSincePrevMs = tsMs != null && prevTs != null ? Math.max(0, tsMs - prevTs) : null;
      if (tsMs != null) prevTs = tsMs;
      let computedAvg: number | null = typeof s.avgEntryAfter === "number" ? s.avgEntryAfter : null;
      if (computedAvg == null && runningAvg != null && runningQty > 0) {
        const nextQty = runningQty + s.qty;
        computedAvg = round2((runningAvg * runningQty + s.price * s.qty) / nextQty);
      }
      runningQty += s.qty;
      if (computedAvg != null) runningAvg = computedAvg;
      const cls = s.classification ?? (s.inProfitAtAdd ? "CONVICTION" : "AVERAGING_RISK");
      scaleIns.push({
        scaleInNumber: s.scaleInNumber ?? i + 1,
        label: `Add ${s.scaleInNumber ?? i + 1}`,
        price: s.price,
        qty: s.qty,
        avgEntryAfter: computedAvg,
        marketPrice: s.marketPrice ?? null,
        unrealizedPointsAtAdd: typeof s.unrealizedPointsAtAdd === "number" ? s.unrealizedPointsAtAdd : null,
        rAtTime: s.rAtTime ?? null,
        inProfitAtAdd: Boolean(s.inProfitAtAdd),
        slAtOrBeyondBeAtAdd: Boolean(s.slAtOrBeyondBeAtAdd),
        classification: cls,
        classificationLabel: s.classificationLabel ?? (cls === "CONVICTION" ? "Conviction Add" : "Averaging Risk"),
        tsMs,
        nyTime: formatNyTimeWithSec(tsMs),
        timeSinceEntryMs:
          typeof s.timeSinceEntryMs === "number"
            ? s.timeSinceEntryMs
            : tsMs != null && entryTimeMs != null
              ? Math.max(0, tsMs - entryTimeMs)
              : null,
        timeGapSincePrevMs,
      });
    });
  }

  // SL Stats
  const slGaps = slMoves
    .map((m) => m.timeGapSincePrevMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const slStats = {
    count: slMoves.length,
    trailedCount: slMoves.filter((m) => m.trailed).length,
    widenedCount: slMoves.filter((m) => m.widened).length,
    breakevenCount: slMoves.filter((m) => m.positionBand === "AT_BREAK_EVEN").length,
    profitLockedCount: slMoves.filter((m) => m.positionBand === "IN_PROFIT").length,
    cancelledCount: slMoves.filter((m) => m.cancelled).length,
    avgGapMs: avgOrNull(slGaps),
    minGapMs: slGaps.length > 0 ? Math.min(...slGaps) : null,
    maxGapMs: slGaps.length > 0 ? Math.max(...slGaps) : null,
    firstMoveAfterMs: slMoves[0]?.timeSinceEntryMs ?? exec?.timing?.timeToFirstSlMoveMs ?? null,
  };

  // TP Stats
  const tpGaps = tpMoves
    .map((m) => m.timeGapSincePrevMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const tpStats = {
    count: tpMoves.length,
    avgGapMs: avgOrNull(tpGaps),
    firstMoveAfterMs: tpMoves[0]?.timeSinceEntryMs ?? null,
  };

  // Partial Stats
  const partialStats = {
    count: partials.length,
    totalQty: round4(partials.reduce((sum, p) => sum + p.qty, 0)),
    totalPnl: round2(
      typeof exec?.partialsPnlTotal === "number"
        ? exec.partialsPnlTotal
        : partials.reduce((sum, p) => sum + (p.pnl ?? 0), 0),
    ),
    plannedCount: partials.filter((p) => p.classification === "PLANNED").length,
    fearCount: partials.filter((p) => p.classification === "FEAR").length,
    neutralCount: partials.filter((p) => p.classification === "NEUTRAL").length,
    firstPartialAfterMs: partials[0]?.timeSinceEntryMs ?? exec?.timing?.timeToFirstPartialMs ?? null,
    remainderQty: typeof exec?.remainderQuantity === "number" ? exec.remainderQuantity : null,
    remainderPnl: typeof exec?.remainderPnl === "number" ? exec.remainderPnl : null,
  };

  // Scale-In Stats
  const scaleInStats = {
    count: scaleIns.length,
    totalAddedQty: round4(scaleIns.reduce((sum, s) => sum + s.qty, 0)),
    convictionCount: scaleIns.filter((s) => s.classification === "CONVICTION").length,
    averagingRiskCount: scaleIns.filter((s) => s.classification === "AVERAGING_RISK").length,
  };

  // Timing
  const timeInTradeMs =
    typeof exec?.timing?.timeInTradeMs === "number"
      ? exec.timing.timeInTradeMs
      : entryTimeMs != null && exitTimeMs != null
        ? Math.max(0, exitTimeMs - entryTimeMs)
        : typeof entry.holdMinutes === "number"
          ? Math.round(entry.holdMinutes * 60_000)
          : null;
  const timeInProfitMs = typeof exec?.timing?.timeInProfitMs === "number" ? exec.timing.timeInProfitMs : null;
  const timeInDrawdownMs = typeof exec?.timing?.timeInDrawdownMs === "number" ? exec.timing.timeInDrawdownMs : null;
  const timeAtFlatMs = typeof exec?.timing?.timeAtFlatMs === "number" ? exec.timing.timeAtFlatMs : null;
  const trackedStateTotal = (timeInProfitMs ?? 0) + (timeInDrawdownMs ?? 0) + (timeAtFlatMs ?? 0);
  const timeInProfitPct =
    timeInProfitMs != null && trackedStateTotal > 0 ? round2((timeInProfitMs / trackedStateTotal) * 100) : null;
  const actionGaps = Array.isArray(exec?.timing?.timeBetweenActionsMs) ? exec.timing.timeBetweenActionsMs : [];

  // Excursion (MFE/MAE)
  const mfeMoney = exec?.result?.mfe?.money ?? entry.maxProfit ?? null;
  const mfePoints = exec?.result?.mfe?.points ?? null;
  const mfePrice = exec?.result?.mfe?.price ?? entry.maxProfitPrice ?? null;
  const maeMoney = exec?.result?.mae?.money ?? entry.maxLoss ?? null;
  const maePoints = exec?.result?.mae?.points ?? null;
  const maePrice = exec?.result?.mae?.price ?? entry.maxLossPrice ?? null;
  const captureEfficiencyPct =
    entry.pnl > 0 && mfeMoney != null && mfeMoney > 0
      ? round2(Math.min(100, Math.max(0, (entry.pnl / mfeMoney) * 100)))
      : null;
  const givebackMoney =
    mfeMoney != null && mfeMoney > entry.pnl ? round2(mfeMoney - entry.pnl) : null;

  // Psychology
  const tags = Array.from(new Set([...(psy?.tags ?? []), ...(entry.tags ?? [])]));
  const psychology = {
    verdict: psy?.verdict ?? null,
    disciplineScore: typeof psy?.disciplineScore === "number" ? psy.disciplineScore : null,
    tooShort: Boolean(psy?.tooShort),
    chokedTrade: Boolean(psy?.chokedTrade),
    ruleBroken: Boolean(entry.ruleBroken || tags.includes("BROKEN_RULE") || slStats.widenedCount > 0),
    tags,
    reasons: psy?.reasons ?? [],
    factors: psy?.factors ?? [],
    factualItems: psy?.factualItems ?? [],
    narrative: psy?.narrative ?? null,
  };

  // Chronological unified timeline
  const rawTimeline: Array<Omit<ExecutionTimelineEvent, "timeGapSincePrevActionMs">> = [];
  if (entryTimeMs != null && avgEntry != null) {
    const initQty = exec?.entries?.[0]?.qty ?? totalQty;
    rawTimeline.push({
      id: "entry",
      kind: "entry",
      title: `Entry ${entry.direction === "short" ? "Short" : "Long"}`,
      detail: `${initQty != null ? `${initQty} @ ` : ""}${exec?.initialEntryPrice ?? avgEntry}`,
      tone: "neutral",
      tsMs: entryTimeMs,
      nyTime: formatNyTimeWithSec(entryTimeMs),
      timeSinceEntryMs: 0,
    });
  }
  for (const m of slMoves) {
    const bandLabel = m.cancelled
      ? "Cancelled"
      : m.widened
        ? "Widened"
        : m.positionBand === "IN_PROFIT"
          ? `In profit${m.lockedR > 0 ? ` (+${m.lockedR}R)` : ""}`
          : m.positionBand === "AT_BREAK_EVEN"
            ? "Break-even"
            : "Tightened";
    rawTimeline.push({
      id: `sl-${m.index}`,
      kind: "sl",
      title: `${m.label} · ${bandLabel}`,
      detail: m.cancelled
        ? `Removed from ${m.fromPrice ?? "—"}`
        : `${m.fromPrice ?? "—"} → ${m.toPrice ?? "—"}${m.distancePoints != null ? ` (${m.distancePoints} pts)` : ""}`,
      tone: m.widened || m.cancelled ? "loss" : m.positionBand === "IN_PROFIT" ? "profit" : "gold",
      tsMs: m.tsMs,
      nyTime: m.nyTime,
      timeSinceEntryMs: m.timeSinceEntryMs,
    });
  }
  for (const m of tpMoves) {
    rawTimeline.push({
      id: `tp-${m.index}`,
      kind: "tp",
      title: `${m.label} · ${m.cancelled ? "Cancelled" : "Moved"}`,
      detail: m.cancelled
        ? `Removed from ${m.fromPrice ?? "—"}`
        : `${m.fromPrice ?? "—"} → ${m.toPrice ?? "—"}${m.distancePoints != null ? ` (${m.distancePoints} pts)` : ""}`,
      tone: "gold",
      tsMs: m.tsMs,
      nyTime: m.nyTime,
      timeSinceEntryMs: m.timeSinceEntryMs,
    });
  }
  for (const p of partials) {
    rawTimeline.push({
      id: `partial-${p.partialNumber}`,
      kind: "partial",
      title: `${p.label} · ${p.classificationLabel}`,
      detail: `Closed ${p.qty} @ ${p.price}${p.rAtTime != null ? ` (${p.rAtTime >= 0 ? "+" : ""}${p.rAtTime}R)` : ""}`,
      tone: p.classification === "FEAR" ? "loss" : p.classification === "PLANNED" ? "profit" : "gold",
      tsMs: p.tsMs,
      nyTime: p.nyTime,
      timeSinceEntryMs: p.timeSinceEntryMs,
    });
  }
  for (const s of scaleIns) {
    rawTimeline.push({
      id: `scale-${s.scaleInNumber}`,
      kind: "scale-in",
      title: `${s.label} · ${s.classificationLabel}`,
      detail: `+${s.qty} @ ${s.price}${s.avgEntryAfter != null ? ` (avg ${s.avgEntryAfter})` : ""}`,
      tone: s.classification === "CONVICTION" ? "profit" : "loss",
      tsMs: s.tsMs,
      nyTime: s.nyTime,
      timeSinceEntryMs: s.timeSinceEntryMs,
    });
  }
  if (exitTimeMs != null && (exec?.finalExitPrice ?? entry.exitPrice) != null) {
    const reason = exec?.exitReason ?? (entry.exitReason ? entry.exitReason.toUpperCase() : "EXIT");
    rawTimeline.push({
      id: "exit",
      kind: "exit",
      title: `Exit · ${reason}`,
      detail: `@ ${exec?.finalExitPrice ?? entry.exitPrice}`,
      tone: entry.pnl >= 0 ? "profit" : "loss",
      tsMs: exitTimeMs,
      nyTime: formatNyTimeWithSec(exitTimeMs),
      timeSinceEntryMs: timeInTradeMs,
    });
  }
  rawTimeline.sort((a, b) => (a.tsMs ?? 0) - (b.tsMs ?? 0));
  let prevActionTs: number | null = null;
  const timeline: ExecutionTimelineEvent[] = rawTimeline.map((ev) => {
    const gap = ev.tsMs != null && prevActionTs != null ? Math.max(0, ev.tsMs - prevActionTs) : null;
    if (ev.tsMs != null) prevActionTs = ev.tsMs;
    return { ...ev, timeGapSincePrevActionMs: gap };
  });

  const hasMemory = Boolean(
    exec ||
      psy ||
      cs?.capturedAutomatically ||
      slMoves.length > 0 ||
      tpMoves.length > 0 ||
      partials.length > 0 ||
      scaleIns.length > 0,
  );

  return {
    hasMemory,
    capturedAutomatically: Boolean(cs?.capturedAutomatically),
    platform: cs?.platform ?? entry.brokerSource ?? null,
    rawSymbol: cs?.rawSymbol ?? null,
    pointValue,
    entryTimeMs,
    exitTimeMs,
    entryTimeNy: formatNyTimeWithSec(entryTimeMs),
    exitTimeNy: formatNyTimeWithSec(exitTimeMs),
    exitReason:
      exec?.exitReason ??
      (entry.exitReason === "tp" ? "TP" : entry.exitReason === "sl" || entry.exitReason === "trailed-sl" ? "SL" : entry.exitReason === "manual" ? "MANUAL" : null),

    initialEntry: exec?.initialEntryPrice ?? entry.entryPrice ?? null,
    averageEntry: avgEntry,
    initialQty: exec?.entries?.[0]?.qty ?? totalQty,
    totalQty,
    initialSl: exec?.riskPlan?.initialSl ?? entry.initialStopLoss ?? entry.stopLoss ?? null,
    finalSl: exec?.riskPlan?.finalSl ?? entry.stopLoss ?? null,
    initialTp: exec?.riskPlan?.initialTp ?? entry.takeProfit ?? null,
    finalTp: exec?.riskPlan?.finalTp ?? entry.takeProfit ?? null,
    initialRiskPoints,
    initialRiskMoney: exec?.riskPlan?.initialRiskMoney ?? null,
    plannedRR: exec?.riskPlan?.plannedRR ?? null,
    grossPnl: typeof exec?.result?.grossPnl === "number" ? exec.result.grossPnl : null,
    fees: typeof exec?.result?.fees === "number" ? exec.result.fees : typeof entry.fees === "number" ? entry.fees : null,
    netPnl: typeof exec?.result?.netPnl === "number" ? exec.result.netPnl : entry.pnl,
    rMultiple: exec?.result?.rMultiple ?? entry.rMultiple ?? entry.rr ?? null,

    slMoves,
    tpMoves,
    partials,
    scaleIns,
    slStats,
    tpStats,
    partialStats,
    scaleInStats,

    timing: {
      timeInTradeMs,
      timeToFirstSlMoveMs: slStats.firstMoveAfterMs,
      timeToFirstPartialMs: partialStats.firstPartialAfterMs,
      timeInProfitMs,
      timeInDrawdownMs,
      timeAtFlatMs,
      timeInProfitPct,
      timeFromMfeToExitMs: exec?.timing?.timeFromMfeToExitMs ?? exec?.exitContext?.timeFromMfeToExitMs ?? null,
      msSinceMae: exec?.timing?.msSinceMae ?? exec?.exitContext?.msSinceMae ?? null,
      avgActionGapMs: avgOrNull(actionGaps),
    },

    excursion: {
      mfePoints,
      mfeMoney,
      mfePrice,
      maePoints,
      maeMoney,
      maePrice,
      captureEfficiencyPct,
      givebackMoney,
      capturedPlannedMovePct: exec?.result?.plannedVsActualExit?.capturedPlannedMovePct ?? null,
    },

    psychology,
    reconciliation: {
      status: rec?.status ?? null,
      autoCorrected: Boolean(rec?.autoCorrected),
      matchedCount: Array.isArray(rec?.matchedRows) ? rec.matchedRows.length : 0,
    },

    timeline,
  };
}

/* ------------------------------------------------------------------ */
/*  Cross-trade Execution Memory Analytics (for /progress → Execution) */
/* ------------------------------------------------------------------ */

export interface BucketSummary {
  label: string;
  count: number;
  wins: number;
  winRate: number;
  totalPnl: number;
  avgPnl: number;
  avgR: number | null;
}

export interface TagBreakdownRow {
  tag: string;
  label: string;
  count: number;
  winRate: number;
  totalPnl: number;
  avgPnl: number;
  avgR: number | null;
}

export interface ExecutionTradeRow {
  entryId: string;
  date: string;
  instrument: string;
  direction: "long" | "short" | null;
  pnl: number;
  rMultiple: number | null;
  entryTimeNy: string | null;
  holdMs: number | null;
  slCount: number;
  slWidenedCount: number;
  avgSlGapMs: number | null;
  tpCount: number;
  partialCount: number;
  scaleInCount: number;
  mfeMoney: number | null;
  maeMoney: number | null;
  disciplineScore: number | null;
  verdict: string | null;
  platform: string | null;
}

export interface ExecutionMemoryAnalytics {
  totalEntries: number;
  trackedCount: number;
  autoCapturedCount: number;
  totalSlMoves: number;
  avgSlMovesPerTrade: number;
  widenedSlTradeCount: number;
  avgSlMoveGapMs: number | null;
  avgTimeToFirstSlMs: number | null;

  slFrequencyBuckets: BucketSummary[];
  slBehaviorBuckets: BucketSummary[];

  tpSummary: {
    tradesWithTpMoves: number;
    untouchedTpCount: number;
    totalTpMoves: number;
    movedTpPnl: number;
    movedTpAvgPnl: number;
    movedTpAvgR: number | null;
    movedTpWinRate: number;
    untouchedTpPnl: number;
    untouchedTpAvgPnl: number;
    untouchedTpAvgR: number | null;
    untouchedTpWinRate: number;
  };

  partialsSummary: {
    tradesWithPartials: number;
    totalPartials: number;
    totalPartialsPnl: number;
    plannedCount: number;
    fearCount: number;
    neutralCount: number;
    plannedPnl: number;
    neutralPnl: number;
    fearPnl: number;
    plannedAvgR: number | null;
    neutralAvgR: number | null;
    fearAvgR: number | null;
    avgTimeToFirstPartialMs: number | null;
    runnerSavedCount: number;
    runnerLeftCount: number;
  };

  scaleInSummary: {
    tradesWithScaleIns: number;
    totalScaleIns: number;
    convictionCount: number;
    averagingCount: number;
    convictionTradeCount: number;
    averagingTradeCount: number;
    convictionTradesPnl: number;
    averagingTradesPnl: number;
    convictionWinRate: number;
    averagingWinRate: number;
    convictionAvgR: number | null;
    averagingAvgR: number | null;
    scaledWinRate: number;
    unscaledWinRate: number;
  };

  excursionSummary: {
    tradesWithExcursion: number;
    winnerExcursionCount: number;
    avgMfeMoney: number | null;
    avgMaeMoney: number | null;
    avgCaptureEfficiencyPct: number | null;
    avgGivebackMoney: number | null;
    avgTimeInProfitPct: number | null;
    avgTimeFromMfeToExitMs: number | null;
  };

  disciplineSummary: {
    avgScore: number | null;
    scoredCount: number;
    ruleBrokenCount: number;
    chokedTradeCount: number;
    tagBreakdown: TagBreakdownRow[];
  };

  recentTrades: ExecutionTradeRow[];
}

function summarizeBucket(label: string, items: Array<{ entry: JournalEntry; mem: TradeExecutionMemory }>): BucketSummary {
  const count = items.length;
  const wins = items.filter((x) => x.entry.pnl > 0).length;
  const totalPnl = round2(items.reduce((s, x) => s + x.entry.pnl, 0));
  const rs = items
    .map((x) => x.entry.rr ?? x.entry.rMultiple ?? null)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  return {
    label,
    count,
    wins,
    winRate: count > 0 ? wins / count : 0,
    totalPnl,
    avgPnl: count > 0 ? round2(totalPnl / count) : 0,
    avgR: rs.length > 0 ? round2(rs.reduce((a, b) => a + b, 0) / rs.length) : null,
  };
}

export function computeExecutionMemoryAnalytics(entries: JournalEntry[]): ExecutionMemoryAnalytics {
  const pairs = entries.map((entry) => ({ entry, mem: extractExecutionMemory(entry) }));
  const tracked = pairs.filter((p) => p.mem.hasMemory);
  const autoCapturedCount = tracked.filter((p) => p.mem.capturedAutomatically).length;

  const totalSlMoves = tracked.reduce((s, p) => s + p.mem.slStats.count, 0);
  const widenedSlTradeCount = tracked.filter((p) => p.mem.slStats.widenedCount > 0).length;
  const allSlGaps = tracked.flatMap((p) =>
    p.mem.slMoves
      .map((m) => m.timeGapSincePrevMs)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v)),
  );
  const firstSlTimes = tracked
    .map((p) => p.mem.slStats.firstMoveAfterMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  const slFrequencyBuckets: BucketSummary[] = [
    summarizeBucket("0 SL moves", tracked.filter((p) => p.mem.slStats.count === 0)),
    summarizeBucket("1–2 SL moves", tracked.filter((p) => p.mem.slStats.count >= 1 && p.mem.slStats.count <= 2)),
    summarizeBucket("3+ SL moves", tracked.filter((p) => p.mem.slStats.count >= 3)),
  ];

  const slBehaviorBuckets: BucketSummary[] = [
    summarizeBucket("Untouched SL", tracked.filter((p) => p.mem.slStats.count === 0)),
    summarizeBucket(
      "Trailed / BE only",
      tracked.filter((p) => p.mem.slStats.count > 0 && p.mem.slStats.widenedCount === 0),
    ),
    summarizeBucket("Widened SL", tracked.filter((p) => p.mem.slStats.widenedCount > 0)),
  ];

  const avgROf = (items: Array<{ entry: JournalEntry }>) => {
    const rs = items
      .map((x) => x.entry.rr ?? x.entry.rMultiple ?? null)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return rs.length > 0 ? round2(rs.reduce((a, b) => a + b, 0) / rs.length) : null;
  };

  // TP summary
  const tpMoved = tracked.filter((p) => p.mem.tpStats.count > 0);
  const tpUntouched = tracked.filter((p) => p.mem.tpStats.count === 0);
  const movedTpPnl = round2(tpMoved.reduce((s, p) => s + p.entry.pnl, 0));
  const untouchedTpPnl = round2(tpUntouched.reduce((s, p) => s + p.entry.pnl, 0));
  const tpSummary = {
    tradesWithTpMoves: tpMoved.length,
    untouchedTpCount: tpUntouched.length,
    totalTpMoves: tracked.reduce((s, p) => s + p.mem.tpStats.count, 0),
    movedTpPnl,
    movedTpAvgPnl: tpMoved.length > 0 ? round2(movedTpPnl / tpMoved.length) : 0,
    movedTpAvgR: avgROf(tpMoved),
    movedTpWinRate: tpMoved.length > 0 ? tpMoved.filter((p) => p.entry.pnl > 0).length / tpMoved.length : 0,
    untouchedTpPnl,
    untouchedTpAvgPnl: tpUntouched.length > 0 ? round2(untouchedTpPnl / tpUntouched.length) : 0,
    untouchedTpAvgR: avgROf(tpUntouched),
    untouchedTpWinRate:
      tpUntouched.length > 0 ? tpUntouched.filter((p) => p.entry.pnl > 0).length / tpUntouched.length : 0,
  };

  // Partials summary
  const withPartials = tracked.filter((p) => p.mem.partialStats.count > 0);
  const allPartials = withPartials.flatMap((p) => p.mem.partials);
  const firstPartialTimes = withPartials
    .map((p) => p.mem.partialStats.firstPartialAfterMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  let runnerSavedCount = 0;
  let runnerLeftCount = 0;
  for (const pt of allPartials) {
    const diff = pt.runnerComparison?.runnerDiffDollars;
    if (typeof diff === "number") {
      if (diff < -0.5) runnerSavedCount += 1;
      else if (diff > 0.5) runnerLeftCount += 1;
    }
  }
  const partialAvgR = (cls: "PLANNED" | "NEUTRAL" | "FEAR") => {
    const rs = allPartials
      .filter((pt) => pt.classification === cls)
      .map((pt) => pt.rAtTime)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return rs.length > 0 ? round2(rs.reduce((a, b) => a + b, 0) / rs.length) : null;
  };
  const partialsSummary = {
    tradesWithPartials: withPartials.length,
    totalPartials: allPartials.length,
    totalPartialsPnl: round2(allPartials.reduce((s, pt) => s + (pt.pnl ?? 0), 0)),
    plannedCount: allPartials.filter((pt) => pt.classification === "PLANNED").length,
    fearCount: allPartials.filter((pt) => pt.classification === "FEAR").length,
    neutralCount: allPartials.filter((pt) => pt.classification === "NEUTRAL").length,
    plannedPnl: round2(
      allPartials.filter((pt) => pt.classification === "PLANNED").reduce((s, pt) => s + (pt.pnl ?? 0), 0),
    ),
    neutralPnl: round2(
      allPartials.filter((pt) => pt.classification === "NEUTRAL").reduce((s, pt) => s + (pt.pnl ?? 0), 0),
    ),
    fearPnl: round2(
      allPartials.filter((pt) => pt.classification === "FEAR").reduce((s, pt) => s + (pt.pnl ?? 0), 0),
    ),
    plannedAvgR: partialAvgR("PLANNED"),
    neutralAvgR: partialAvgR("NEUTRAL"),
    fearAvgR: partialAvgR("FEAR"),
    avgTimeToFirstPartialMs: avgOrNull(firstPartialTimes),
    runnerSavedCount,
    runnerLeftCount,
  };

  // Scale-ins summary
  const withScaleIns = tracked.filter((p) => p.mem.scaleInStats.count > 0);
  const withoutScaleIns = tracked.filter((p) => p.mem.scaleInStats.count === 0);
  const allScaleIns = withScaleIns.flatMap((p) => p.mem.scaleIns);
  const convictionTrades = withScaleIns.filter((p) => p.mem.scaleInStats.averagingRiskCount === 0);
  const averagingTrades = withScaleIns.filter((p) => p.mem.scaleInStats.averagingRiskCount > 0);
  const scaleInSummary = {
    tradesWithScaleIns: withScaleIns.length,
    totalScaleIns: allScaleIns.length,
    convictionCount: allScaleIns.filter((s) => s.classification === "CONVICTION").length,
    averagingCount: allScaleIns.filter((s) => s.classification === "AVERAGING_RISK").length,
    convictionTradeCount: convictionTrades.length,
    averagingTradeCount: averagingTrades.length,
    convictionTradesPnl: round2(convictionTrades.reduce((s, p) => s + p.entry.pnl, 0)),
    averagingTradesPnl: round2(averagingTrades.reduce((s, p) => s + p.entry.pnl, 0)),
    convictionWinRate:
      convictionTrades.length > 0
        ? convictionTrades.filter((p) => p.entry.pnl > 0).length / convictionTrades.length
        : 0,
    averagingWinRate:
      averagingTrades.length > 0
        ? averagingTrades.filter((p) => p.entry.pnl > 0).length / averagingTrades.length
        : 0,
    convictionAvgR: avgROf(convictionTrades),
    averagingAvgR: avgROf(averagingTrades),
    scaledWinRate:
      withScaleIns.length > 0 ? withScaleIns.filter((p) => p.entry.pnl > 0).length / withScaleIns.length : 0,
    unscaledWinRate:
      withoutScaleIns.length > 0
        ? withoutScaleIns.filter((p) => p.entry.pnl > 0).length / withoutScaleIns.length
        : 0,
  };

  // Excursion summary
  const mfeVals = tracked
    .map((p) => p.mem.excursion.mfeMoney)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const maeVals = tracked
    .map((p) => p.mem.excursion.maeMoney)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  // Dollar-weighted capture efficiency across winning trades with positive MFE
  // (avoids dividing negative P&L by tiny positive MFE noise on losing trades).
  const winnerExcursions = tracked.filter(
    (p) => p.entry.pnl > 0 && p.mem.excursion.mfeMoney != null && p.mem.excursion.mfeMoney > 0,
  );
  const totalWinnerPnl = winnerExcursions.reduce((s, p) => s + p.entry.pnl, 0);
  const totalWinnerMfe = winnerExcursions.reduce((s, p) => s + (p.mem.excursion.mfeMoney ?? 0), 0);
  const weightedCaptureEffPct =
    totalWinnerMfe > 0
      ? round2(Math.min(100, Math.max(0, (totalWinnerPnl / totalWinnerMfe) * 100)))
      : null;
  const givebackVals = tracked
    .map((p) => p.mem.excursion.givebackMoney)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const tipVals = tracked
    .map((p) => p.mem.timing.timeInProfitPct)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const mfeExitVals = tracked
    .map((p) => p.mem.timing.timeFromMfeToExitMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));

  const excursionSummary = {
    tradesWithExcursion: Math.max(mfeVals.length, maeVals.length),
    winnerExcursionCount: winnerExcursions.length,
    avgMfeMoney: avgOrNull(mfeVals) != null ? round2(avgOrNull(mfeVals)!) : null,
    avgMaeMoney: avgOrNull(maeVals) != null ? round2(avgOrNull(maeVals)!) : null,
    avgCaptureEfficiencyPct: weightedCaptureEffPct,
    avgGivebackMoney: avgOrNull(givebackVals) != null ? round2(avgOrNull(givebackVals)!) : null,
    avgTimeInProfitPct: avgOrNull(tipVals) != null ? round2(avgOrNull(tipVals)!) : null,
    avgTimeFromMfeToExitMs: avgOrNull(mfeExitVals),
  };

  // Discipline & tags summary
  const scores = tracked
    .map((p) => p.mem.psychology.disciplineScore)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const tagMap = new Map<string, { count: number; wins: number; totalPnl: number; rs: number[] }>();
  for (const { entry, mem } of tracked) {
    const rVal = entry.rr ?? entry.rMultiple ?? null;
    for (const tag of mem.psychology.tags) {
      const prev = tagMap.get(tag) ?? { count: 0, wins: 0, totalPnl: 0, rs: [] };
      prev.count += 1;
      if (entry.pnl > 0) prev.wins += 1;
      prev.totalPnl = round2(prev.totalPnl + entry.pnl);
      if (typeof rVal === "number" && Number.isFinite(rVal)) prev.rs.push(rVal);
      tagMap.set(tag, prev);
    }
  }
  const tagBreakdown: TagBreakdownRow[] = Array.from(tagMap.entries())
    .map(([tag, s]) => ({
      tag,
      label: formatTagLabel(tag),
      count: s.count,
      winRate: s.count > 0 ? s.wins / s.count : 0,
      totalPnl: s.totalPnl,
      avgPnl: s.count > 0 ? round2(s.totalPnl / s.count) : 0,
      avgR: s.rs.length > 0 ? round2(s.rs.reduce((a, b) => a + b, 0) / s.rs.length) : null,
    }))
    .sort((a, b) => b.count - a.count || a.totalPnl - b.totalPnl);

  const disciplineSummary = {
    avgScore: avgOrNull(scores) != null ? Math.round(avgOrNull(scores)!) : null,
    scoredCount: scores.length,
    ruleBrokenCount: tracked.filter((p) => p.mem.psychology.ruleBroken).length,
    chokedTradeCount: tracked.filter((p) => p.mem.psychology.chokedTrade).length,
    tagBreakdown,
  };

  const recentTrades: ExecutionTradeRow[] = [...tracked]
    .sort((a, b) => b.entry.date.localeCompare(a.entry.date) || b.entry.createdAt - a.entry.createdAt)
    .slice(0, 25)
    .map(({ entry, mem }) => ({
      entryId: entry.id,
      date: entry.date,
      instrument: entry.instrument,
      direction: entry.direction,
      pnl: entry.pnl,
      rMultiple: entry.rr ?? entry.rMultiple ?? null,
      entryTimeNy: mem.entryTimeNy ?? (entry.entryTime ? `${entry.entryTime} NY` : null),
      holdMs: mem.timing.timeInTradeMs,
      slCount: mem.slStats.count,
      slWidenedCount: mem.slStats.widenedCount,
      avgSlGapMs: mem.slStats.avgGapMs,
      tpCount: mem.tpStats.count,
      partialCount: mem.partialStats.count,
      scaleInCount: mem.scaleInStats.count,
      mfeMoney: mem.excursion.mfeMoney,
      maeMoney: mem.excursion.maeMoney,
      disciplineScore: mem.psychology.disciplineScore,
      verdict: mem.psychology.verdict,
      platform: mem.platform,
    }));

  return {
    totalEntries: entries.length,
    trackedCount: tracked.length,
    autoCapturedCount,
    totalSlMoves,
    avgSlMovesPerTrade: tracked.length > 0 ? round2(totalSlMoves / tracked.length) : 0,
    widenedSlTradeCount,
    avgSlMoveGapMs: avgOrNull(allSlGaps),
    avgTimeToFirstSlMs: avgOrNull(firstSlTimes),
    slFrequencyBuckets,
    slBehaviorBuckets,
    tpSummary,
    partialsSummary,
    scaleInSummary,
    excursionSummary,
    disciplineSummary,
    recentTrades,
  };
}
