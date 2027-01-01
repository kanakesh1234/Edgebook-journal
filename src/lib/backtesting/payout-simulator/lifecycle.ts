import type { PayoutStageDef, SessionPayoutRequest } from "./types";

/**
 * Canonical 4-stage payout lifecycle shared across all prop firms in Backtesting.
 * Progression is driven purely by saved timestamps so requests survive refresh,
 * navigation, and app restart, and catch up immediately upon reopening.
 */
export const PAYOUT_STAGES: readonly PayoutStageDef[] = [
  {
    id: "requested",
    label: "Requested",
    description: "Payout request saved and queued for compliance review.",
    waitMs: 6_000,
    waitLabel: "6s",
  },
  {
    id: "under_review",
    label: "Under review",
    description: "Checking profit split, drawdown floor, and consistency rules.",
    waitMs: 8_000,
    waitLabel: "8s",
  },
  {
    id: "approved",
    label: "Approved",
    description: "Compliance approved. Releasing funds to your payout destination.",
    waitMs: 8_000,
    waitLabel: "8s",
  },
  {
    id: "paid",
    label: "Paid",
    description: "Payout settled and recorded in your session history.",
    waitMs: 0,
    waitLabel: "Paid",
  },
] as const;

export const DUPLICATE_WINDOW_MS = 3_000;

export function getStageDefs(req?: Pick<SessionPayoutRequest, "stageDurationsMs"> | null): PayoutStageDef[] {
  const custom = req?.stageDurationsMs;
  if (!custom || custom.length !== PAYOUT_STAGES.length) {
    return PAYOUT_STAGES.map((s) => ({ ...s }));
  }
  return PAYOUT_STAGES.map((s, idx) => {
    const ms = Math.max(0, Number.isFinite(custom[idx]) ? custom[idx]! : s.waitMs);
    return {
      ...s,
      waitMs: idx === PAYOUT_STAGES.length - 1 ? 0 : ms,
      waitLabel: idx === PAYOUT_STAGES.length - 1 ? "Paid" : formatDurationLabel(ms),
    };
  });
}

function formatDurationLabel(ms: number): string {
  if (ms <= 0) return "Done";
  const sec = Math.ceil(ms / 1000);
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const remS = sec % 60;
  return remS > 0 ? `${min}m ${remS}s` : `${min}m`;
}

/**
 * Pure timestamp-based advancement for a single payout request.
 * Moves through Requested -> Under review -> Approved -> Paid based on
 * saved `statusEnteredAtMs` and stage durations, catching up across any
 * number of elapsed stages when the app is refreshed or reopened later.
 */
export function advanceRequestByTimestamp(
  req: SessionPayoutRequest,
  nowMs: number,
): { request: SessionPayoutRequest; changed: boolean } {
  if (req.outcome !== "active") {
    return { request: req, changed: false };
  }

  const stages = getStageDefs(req);
  const maxIdx = stages.length - 1;
  let idx = Math.max(0, Math.min(maxIdx, req.currentStatusIndex));
  let enteredAt = Number.isFinite(req.statusEnteredAtMs) ? req.statusEnteredAtMs : req.createdAtMs;
  const history = Array.isArray(req.statusHistory) ? [...req.statusHistory] : [];
  let changed = false;

  // Normalize legacy 3-stage requests cleanly into the 4-stage timeline
  if (idx >= maxIdx) {
    return {
      request: {
        ...req,
        currentStatusIndex: maxIdx,
        outcome: "paid",
      },
      changed: true,
    };
  }

  while (idx < maxIdx) {
    const st = stages[idx]!;
    if (st.waitMs <= 0) break;
    if (nowMs - enteredAt < st.waitMs) break;
    enteredAt += st.waitMs;
    idx += 1;
    const nextSt = stages[idx]!;
    if (!history.some((h) => h.statusId === nextSt.id)) {
      history.push({
        statusId: nextSt.id,
        label: nextSt.label,
        atMs: enteredAt,
      });
    }
    changed = true;
  }

  if (!changed) {
    return { request: req, changed: false };
  }

  return {
    request: {
      ...req,
      currentStatusIndex: idx,
      statusEnteredAtMs: enteredAt,
      outcome: idx === maxIdx ? "paid" : "active",
      statusHistory: history,
    },
    changed: true,
  };
}

/**
 * Advance every active request in a session list using `nowMs`.
 */
export function advanceAllRequestsByTimestamp(
  requests: SessionPayoutRequest[],
  nowMs: number,
): { requests: SessionPayoutRequest[]; changed: boolean } {
  let anyChanged = false;
  const next = requests.map((r) => {
    const res = advanceRequestByTimestamp(r, nowMs);
    if (res.changed) anyChanged = true;
    return res.request;
  });
  return { requests: next, changed: anyChanged };
}

/**
 * Manually fast-forward an active request by 1 stage (for simulation controls).
 */
export function fastForwardRequestOneStage(
  req: SessionPayoutRequest,
  nowMs: number,
): SessionPayoutRequest {
  if (req.outcome !== "active") return req;
  const stages = getStageDefs(req);
  const nextIdx = req.currentStatusIndex + 1;
  if (nextIdx >= stages.length) return req;
  const nextSt = stages[nextIdx]!;
  return {
    ...req,
    currentStatusIndex: nextIdx,
    statusEnteredAtMs: nowMs,
    outcome: nextIdx === stages.length - 1 ? "paid" : "active",
    statusHistory: [
      ...req.statusHistory,
      { statusId: nextSt.id, label: nextSt.label, atMs: nowMs },
    ],
  };
}

/**
 * Mark an active request as denied or failed, keeping it permanently in history
 * with its reason and releasing its reserved balance.
 */
export function markRequestDenied(
  req: SessionPayoutRequest,
  params: { label: string; reason: string; nowMs: number; statusId?: "denied" | "failed" },
): SessionPayoutRequest {
  if (req.outcome !== "active") return req;
  const tag = params.statusId ?? "denied";
  return {
    ...req,
    outcome: "denied",
    denialLabel: params.label,
    denialReason: params.reason,
    statusHistory: [
      ...req.statusHistory,
      {
        statusId: tag,
        label: `${tag === "failed" ? "Failed" : "Denied"}: ${params.label}`,
        atMs: params.nowMs,
      },
    ],
  };
}

/**
 * Check if a candidate submission is a duplicate (same idempotency key or
 * rapid double-click for the same session/amount/method within DUPLICATE_WINDOW_MS).
 */
export function findDuplicateRequest(
  existing: SessionPayoutRequest[],
  candidate: {
    sessionId: string;
    grossAmount: number;
    methodId: string;
    idempotencyKey?: string;
    nowMs: number;
  },
): SessionPayoutRequest | null {
  for (const r of existing) {
    if (r.sessionId !== candidate.sessionId) continue;
    if (candidate.idempotencyKey && r.idempotencyKey && r.idempotencyKey === candidate.idempotencyKey) {
      return r;
    }
    if (
      r.outcome === "active" &&
      r.methodId === candidate.methodId &&
      Math.abs(r.grossAmount - candidate.grossAmount) < 0.005 &&
      Math.abs(candidate.nowMs - r.createdAtMs) <= DUPLICATE_WINDOW_MS
    ) {
      return r;
    }
  }
  return null;
}

/**
 * Merge two lists of payout requests (e.g. localStorage + IndexedDB/Drive session)
 * without ever losing a request or regressing a request's status.
 */
export function mergePayoutRequestLists(
  a: SessionPayoutRequest[] | undefined,
  b: SessionPayoutRequest[] | undefined,
): SessionPayoutRequest[] {
  const map = new Map<string, SessionPayoutRequest>();
  const rank = (r: SessionPayoutRequest) => {
    const outcomeWeight = r.outcome === "paid" || r.outcome === "denied" ? 100 : 0;
    return outcomeWeight + r.currentStatusIndex * 10 + (r.statusHistory?.length ?? 0);
  };
  for (const list of [a ?? [], b ?? []]) {
    for (const r of list) {
      if (!r || !r.id) continue;
      const prev = map.get(r.id);
      if (!prev) {
        map.set(r.id, r);
      } else if (
        rank(r) > rank(prev) ||
        (rank(r) === rank(prev) && r.statusEnteredAtMs > prev.statusEnteredAtMs)
      ) {
        map.set(r.id, r);
      }
    }
  }
  return Array.from(map.values())
    .sort((x, y) => y.createdAtMs - x.createdAtMs)
    .slice(0, 50);
}

/**
 * Remaining milliseconds until the current stage advances (0 if terminal or overdue).
 */
export function getRemainingStageMs(req: SessionPayoutRequest, nowMs: number): number {
  if (req.outcome !== "active") return 0;
  const stages = getStageDefs(req);
  const st = stages[req.currentStatusIndex];
  if (!st || st.waitMs <= 0) return 0;
  return Math.max(0, st.waitMs - (nowMs - req.statusEnteredAtMs));
}

export function getRequestStatusLabel(req: SessionPayoutRequest): string {
  if (req.outcome === "denied") return req.denialLabel ?? "Denied";
  if (req.outcome === "paid") return "Paid";
  const stages = getStageDefs(req);
  return stages[req.currentStatusIndex]?.label ?? "Requested";
}
