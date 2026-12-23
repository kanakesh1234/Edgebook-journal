import "server-only";

import fs from "node:fs/promises";
import path from "node:path";
import { PROP_FIRMS, PROP_PRESETS, type PropPreset, type PropPresetOverride } from "@/lib/prop-presets";
import { PROP_FIRM_DETAILS } from "@/lib/prop-firm-details";
import { computeNextRefreshAt } from "@/lib/prop-refresh";
import { isAdminDriveConfigured, readMetaJson, writeMetaJson } from "@/lib/server/admin-drive";
import { runLivePropRulesSync } from "@/lib/server/prop-scraper";
import { buildDefaultReviewRecord, fetchAllowedFirmReview } from "./reviews";
import type {
  FirmEdgeSnapshot,
  FirmReviewRecord,
  PendingRuleChange,
  RuleDiffField,
} from "./types";

const SNAPSHOT_META_FILE = "firm-edge-snapshot.json";
const LOCAL_SNAPSHOT_PATH = path.join(process.cwd(), ".data", SNAPSHOT_META_FILE);

let memorySnapshot: FirmEdgeSnapshot | null = null;
let inflightRefresh: Promise<FirmEdgeSnapshot> | null = null;

function buildEmptySnapshot(): FirmEdgeSnapshot {
  const reviewsByFirm: Record<string, FirmReviewRecord> = {};
  for (const firm of PROP_FIRMS) {
    reviewsByFirm[firm.id] = buildDefaultReviewRecord(firm.id);
  }
  return {
    version: 1,
    lastAttemptedAt: null,
    lastSucceededAt: null,
    nextRefreshAt: computeNextRefreshAt(),
    fetchStatus: "idle",
    lastError: null,
    reviewsByFirm,
    approvedRuleOverrides: {},
    pendingRuleChanges: [],
  };
}

function hydrateMissingReviewFirms(snapshot: FirmEdgeSnapshot): FirmEdgeSnapshot {
  const reviews = { ...snapshot.reviewsByFirm };
  for (const firm of PROP_FIRMS) {
    if (!reviews[firm.id]) {
      reviews[firm.id] = buildDefaultReviewRecord(firm.id);
    }
  }
  return { ...snapshot, reviewsByFirm: reviews };
}

export async function loadFirmEdgeSnapshot(): Promise<FirmEdgeSnapshot> {
  if (memorySnapshot) return hydrateMissingReviewFirms(memorySnapshot);

  if (isAdminDriveConfigured()) {
    try {
      const stored = await readMetaJson<FirmEdgeSnapshot | null>(SNAPSHOT_META_FILE, null);
      if (stored && typeof stored.version === "number") {
        memorySnapshot = hydrateMissingReviewFirms(stored);
        return memorySnapshot;
      }
    } catch {
      // Fall through to local disk fallback
    }
  }

  try {
    const raw = await fs.readFile(LOCAL_SNAPSHOT_PATH, "utf8");
    const parsed = JSON.parse(raw) as FirmEdgeSnapshot;
    if (parsed && typeof parsed.version === "number") {
      memorySnapshot = hydrateMissingReviewFirms(parsed);
      return memorySnapshot;
    }
  } catch {
    // File not yet created
  }

  memorySnapshot = buildEmptySnapshot();
  return memorySnapshot;
}

export async function saveFirmEdgeSnapshot(snapshot: FirmEdgeSnapshot): Promise<void> {
  memorySnapshot = hydrateMissingReviewFirms(snapshot);

  if (isAdminDriveConfigured()) {
    try {
      await writeMetaJson(SNAPSHOT_META_FILE, memorySnapshot);
    } catch {
      // Non-fatal: also write local fallback if writable
    }
  }

  try {
    await fs.mkdir(path.dirname(LOCAL_SNAPSHOT_PATH), { recursive: true });
    await fs.writeFile(LOCAL_SNAPSHOT_PATH, JSON.stringify(memorySnapshot, null, 2), "utf8");
  } catch {
    // Ephemeral / read-only filesystem on Vercel — in-memory + Admin Drive handle persistence
  }
}

const TRACKED_RULE_FIELDS: { key: keyof PropPresetOverride; label: string }[] = [
  { key: "profitTarget", label: "Profit Target" },
  { key: "maxLoss", label: "Max Drawdown" },
  { key: "drawdownMode", label: "Drawdown Mode" },
  { key: "trailingBasis", label: "Trailing Basis" },
  { key: "dailyLossLimit", label: "Daily Loss Limit" },
  { key: "consistencyLimitPct", label: "Consistency Cap" },
  { key: "minTradingDays", label: "Min Trading Days" },
  { key: "listPrice", label: "Evaluation Fee" },
  { key: "activationFee", label: "Activation Fee" },
  { key: "resetFee", label: "Reset Fee" },
];

function formatRuleValue(key: keyof PropPresetOverride, val: unknown): string {
  if (val == null || val === "") return "None";
  if (
    key === "profitTarget" ||
    key === "maxLoss" ||
    key === "dailyLossLimit" ||
    key === "listPrice" ||
    key === "activationFee" ||
    key === "resetFee"
  ) {
    return `$${Number(val).toLocaleString("en-US")}`;
  }
  if (key === "consistencyLimitPct") return `${val}%`;
  return String(val);
}

function diffPresetOverrides(
  incomingOverrides: Record<string, PropPresetOverride>,
  approvedOverrides: Record<string, PropPresetOverride>,
  existingPending: PendingRuleChange[],
  detectedAt: string,
): PendingRuleChange[] {
  const presetMap = new Map<string, PropPreset>(PROP_PRESETS.map((p) => [p.id, p]));
  const nextPendingMap = new Map<string, PendingRuleChange>(
    existingPending.map((c) => [c.presetId, c]),
  );

  for (const [presetId, incoming] of Object.entries(incomingOverrides)) {
    const basePreset = presetMap.get(presetId);
    if (!basePreset) continue;
    const currentEffective: PropPreset = {
      ...basePreset,
      ...(approvedOverrides[presetId] ?? {}),
    };

    const diffs: RuleDiffField[] = [];
    const patch: PropPresetOverride = {};

    for (const { key, label } of TRACKED_RULE_FIELDS) {
      if (!(key in incoming)) continue;
      const incomingVal = incoming[key];
      const currentVal = currentEffective[key as keyof PropPreset];
      if (JSON.stringify(incomingVal ?? null) !== JSON.stringify(currentVal ?? null)) {
        diffs.push({
          field: String(key),
          label,
          oldValue: formatRuleValue(key, currentVal),
          newValue: formatRuleValue(key, incomingVal),
        });
        (patch as Record<string, unknown>)[key] = incomingVal;
      }
    }

    if (diffs.length > 0) {
      const details = PROP_FIRM_DETAILS[basePreset.firmId];
      nextPendingMap.set(presetId, {
        id: `${presetId}::${detectedAt.slice(0, 10)}`,
        firmId: basePreset.firmId,
        firmName: details?.name ?? basePreset.firmName,
        presetId,
        planName: `${basePreset.planName} (${basePreset.sizeLabel})`,
        detectedAt,
        sourceUrl: details?.sources?.[0] ?? null,
        changes: diffs,
        overridePatch: patch,
      });
    }
  }

  return [...nextPendingMap.values()];
}

/**
 * Daily scheduled server refresh for Firm Edge:
 * 1. Refreshes official rule pages (via runLivePropRulesSync) and stages any rule
 *    differences in `pendingRuleChanges` — NEVER auto-applying them until user approval.
 * 2. Refreshes allowed official review APIs (Trustpilot Business Unit API if configured,
 *    never scraping banned sites, never inventing numbers).
 * 3. On any fetch failure, preserves previous cached data and its original date.
 */
export async function runFirmEdgeDailyRefresh(opts?: {
  force?: boolean;
}): Promise<FirmEdgeSnapshot> {
  if (inflightRefresh) return inflightRefresh;

  const task = (async () => {
    const prev = await loadFirmEdgeSnapshot();
    const nowIso = new Date().toISOString();
    let ruleFetchFailed = false;
    let reviewFailures = 0;
    let lastError: string | null = null;
    let nextPending = [...prev.pendingRuleChanges];

    // 1. Official prop rules sync (stage diffs for approval; never auto-apply)
    try {
      const liveSync = await runLivePropRulesSync({
        prevState: null,
        force: opts?.force,
      });
      if (liveSync.presetOverrides && Object.keys(liveSync.presetOverrides).length > 0) {
        nextPending = diffPresetOverrides(
          liveSync.presetOverrides,
          prev.approvedRuleOverrides,
          prev.pendingRuleChanges,
          nowIso,
        );
      }
      if ((liveSync.reachableFirms ?? 0) === 0 && (liveSync.checkedFirms ?? 0) > 0) {
        ruleFetchFailed = true;
        lastError = "Official firm rule pages unreachable — keeping prior verified rules";
      }
    } catch (err) {
      ruleFetchFailed = true;
      lastError = err instanceof Error ? err.message : "Rule refresh failed";
    }

    // 2. Allowed official review APIs (preserves prior data + fetchedAt on failure)
    const nextReviews: Record<string, FirmReviewRecord> = { ...prev.reviewsByFirm };
    const firmIds = PROP_FIRMS.map((f) => f.id);
    const reviewResults = await Promise.all(
      firmIds.map(async (firmId) => {
        const res = await fetchAllowedFirmReview(firmId, prev.reviewsByFirm[firmId]);
        return { firmId, ...res };
      }),
    );

    for (const r of reviewResults) {
      nextReviews[r.firmId] = r.record;
      if (r.failed) reviewFailures++;
    }

    const totalFailed = ruleFetchFailed && reviewFailures === firmIds.length;
    const partialFailed = ruleFetchFailed || reviewFailures > 0;
    const fetchStatus = totalFailed ? "failed" : partialFailed ? "partial" : "ok";

    const nextSnapshot: FirmEdgeSnapshot = {
      version: 1,
      lastAttemptedAt: nowIso,
      // On complete failure, keep old lastSucceededAt so UI shows the old data's date
      lastSucceededAt: totalFailed ? prev.lastSucceededAt : nowIso,
      nextRefreshAt: computeNextRefreshAt(),
      fetchStatus,
      lastError: partialFailed ? (lastError ?? `${reviewFailures} review source(s) failed`) : null,
      reviewsByFirm: nextReviews,
      approvedRuleOverrides: prev.approvedRuleOverrides,
      pendingRuleChanges: nextPending,
    };

    await saveFirmEdgeSnapshot(nextSnapshot);
    return nextSnapshot;
  })();

  inflightRefresh = task;
  try {
    return await task;
  } finally {
    if (inflightRefresh === task) inflightRefresh = null;
  }
}

/**
 * Approve a pending rule change so it takes effect in Firm Edge scoring.
 */
export async function approvePendingRuleChange(
  changeId: string,
): Promise<{ snapshot: FirmEdgeSnapshot; applied: boolean }> {
  const prev = await loadFirmEdgeSnapshot();
  const target = prev.pendingRuleChanges.find((c) => c.id === changeId);
  if (!target) {
    return { snapshot: prev, applied: false };
  }

  const nextApproved: Record<string, PropPresetOverride> = {
    ...prev.approvedRuleOverrides,
    [target.presetId]: {
      ...(prev.approvedRuleOverrides[target.presetId] ?? {}),
      ...target.overridePatch,
    },
  };
  const nextPending = prev.pendingRuleChanges.filter((c) => c.id !== changeId);

  const next: FirmEdgeSnapshot = {
    ...prev,
    approvedRuleOverrides: nextApproved,
    pendingRuleChanges: nextPending,
  };
  await saveFirmEdgeSnapshot(next);
  return { snapshot: next, applied: true };
}

/**
 * Dismiss a pending rule change without applying it to scores.
 */
export async function dismissPendingRuleChange(
  changeId: string,
): Promise<{ snapshot: FirmEdgeSnapshot; dismissed: boolean }> {
  const prev = await loadFirmEdgeSnapshot();
  const exists = prev.pendingRuleChanges.some((c) => c.id === changeId);
  if (!exists) {
    return { snapshot: prev, dismissed: false };
  }

  const next: FirmEdgeSnapshot = {
    ...prev,
    pendingRuleChanges: prev.pendingRuleChanges.filter((c) => c.id !== changeId),
  };
  await saveFirmEdgeSnapshot(next);
  return { snapshot: next, dismissed: true };
}
