import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";
import type { JournalEntry, JournalSettings, TradePlan } from "../../src/lib/types.ts";
import {
  clearAllDraftCaches,
  clearPlanDraftCache,
  loadPlanDraftCache,
  mergeJournalPayloads,
  savePlanDraftCache,
  type JournalPayload,
} from "../../src/lib/services/storage.ts";
import { resolveSnapshotLevels, shouldApplyLiveFieldUpdate } from "../../src/lib/stop-trail.ts";

const baseSettings = {
  traderName: "Tester",
  startingEquity: 50000,
  targetEquity: 53000,
  maxDrawdown: 2000,
  currency: "USD",
  handle: "tester",
  playbook: [
    {
      id: "pb-1",
      name: "London Sweep",
      description: "",
      rules: [{ id: "r1", text: "Wait for sweep of prior session low", description: "Needs clear displacement" }],
      createdAt: 100,
      updatedAt: 100,
      version: 1,
    },
  ],
  challenges: [
    {
      id: "ch-1",
      name: "50K Combine",
      startingBalance: 50000,
      targetBalance: 53000,
      maxDrawdown: 2000,
      createdAt: 100,
    },
  ],
} as unknown as JournalSettings;

const mkEntry = (id: string, pnl: number, updatedAt: number, planId?: string): JournalEntry =>
  ({
    id,
    date: "2026-11-27",
    pnl,
    rr: 2,
    instrument: "MNQ",
    direction: "long",
    setup: "London Sweep",
    setupId: "pb-1",
    notes: `Trade ${id}`,
    images: [],
    planId,
    createdAt: 100,
    updatedAt,
  }) as unknown as JournalEntry;

const mkPlan = (id: string, thesis: string, updatedAt: number): TradePlan =>
  ({
    id,
    date: "2026-11-27",
    playbookId: "pb-1",
    playbookName: "London Sweep",
    thesis,
    status: "executed",
    rules: [],
    createdAt: 100,
    updatedAt,
  }) as unknown as TradePlan;

// 1. Bidirectional pending merge keeps records created on BOTH sides without duplicates
{
  const cloud: JournalPayload = {
    version: 2,
    storedAt: 2000,
    entries: [
      mkEntry("e1", 200, 1500, "p1"),
      mkEntry("e2", 350, 1600, "p2"),
    ],
    plans: [
      mkPlan("p1", "Updated website thesis", 1500),
      mkPlan("p2", "Website plan", 1600),
    ],
    dayLogs: [{ date: "2026-11-25", reason: "No setup", createdAt: 100 }],
    settings: baseSettings,
  };

  const localPending: JournalPayload = {
    version: 2,
    entries: [
      mkEntry("e1", 100, 1200, "p1"),
      mkEntry("e3", 450, 1900, "p3"),
    ],
    plans: [
      mkPlan("p1", "Older thesis", 1200),
      mkPlan("p3", "Quick Plan thesis", 1900),
    ],
    dayLogs: [{ date: "2026-11-26", reason: "Holiday", createdAt: 200 }],
    settings: baseSettings,
  };

  const merged = mergeJournalPayloads(localPending, cloud);
  assert.equal(merged.entries.length, 3);
  assert.equal(merged.entries.find((e) => e.id === "e1")?.pnl, 200);
  assert.equal(merged.entries.find((e) => e.id === "e2")?.pnl, 350);
  assert.equal(merged.entries.find((e) => e.id === "e3")?.pnl, 450);
  assert.equal(merged.plans?.length, 3);
  assert.equal(merged.dayLogs?.length, 2);
  assert.equal(merged.storedAt, 2000);
}

// 2. Local newer edit wins cleanly
{
  const cloud: JournalPayload = {
    version: 2,
    entries: [mkEntry("e1", 100, 1000, "p1")],
    plans: [mkPlan("p1", "Cloud thesis", 1000)],
    dayLogs: [],
    settings: baseSettings,
  };
  const localNewer: JournalPayload = {
    version: 2,
    entries: [mkEntry("e1", 775, 2500, "p1")],
    plans: [mkPlan("p1", "Quick Plan revised thesis", 2500)],
    dayLogs: [],
    settings: baseSettings,
  };
  const merged = mergeJournalPayloads(localNewer, cloud);
  assert.equal(merged.entries.length, 1);
  assert.equal(merged.entries[0]?.pnl, 775);
  assert.equal(merged.plans?.[0]?.thesis, "Quick Plan revised thesis");
}

// 3. Tombstones prevent deleted entries from resurrecting
{
  const cloudWithStaleEntry: JournalPayload = {
    version: 2,
    storedAt: 1000,
    entries: [mkEntry("e-del", 150, 1000), mkEntry("e-keep", 300, 1000)],
    plans: [],
    dayLogs: [],
    settings: baseSettings,
  };
  const localAfterDelete: JournalPayload = {
    version: 2,
    entries: [mkEntry("e-keep", 300, 1000)],
    plans: [],
    dayLogs: [],
    settings: baseSettings,
    deletedEntryIds: { "e-del": 2000 },
  };
  const merged = mergeJournalPayloads(localAfterDelete, cloudWithStaleEntry);
  assert.equal(merged.entries.length, 1);
  assert.equal(merged.entries[0]?.id, "e-keep");
}

// 4. Server Drive folder resolution includes recordings
{
  const authedDriveSrc = fs.readFileSync(path.resolve("src/lib/server/authed-drive.ts"), "utf8");
  assert.ok(authedDriveSrc.includes('"recordings"'));
}

// 5. Draft cache clear works cleanly
{
  const store = new Map<string, string>();
  const prevWin = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  };
  try {
    savePlanDraftCache({
      date: "2026-12-01",
      updatedAt: 1000,
      step: "trade",
      thesis: "Bearish breakdown",
      emotion: "CALM",
      emotionReason: "",
      newsAnswer: false,
      newsEvents: [],
      thoughts: [{ id: "t1", text: "Wait for pullback" }],
      watch: [],
      instrument: "MNQ",
      draw: "",
      playbookId: "pb-1",
      ruleStates: {},
      pnl: "-41",
      direction: "short",
      tradeDate: "2026-12-01",
      rr: "",
      entryTime: "10:15",
      exitTime: "10:22",
      entryPrice: "27470",
      exitPrice: "27490.5",
      stopLoss: "27490.5",
      takeProfit: "27430",
      quantity: "1",
      images: [],
    });
    assert.equal(loadPlanDraftCache("2026-12-01")?.step, "trade");
    clearAllDraftCaches();
    assert.equal(loadPlanDraftCache("2026-12-01"), null);
    clearPlanDraftCache();
    assert.equal(loadPlanDraftCache("2026-12-01"), null);
  } finally {
    (globalThis as { window?: unknown }).window = prevWin;
  }
}

// 6. Xcode project.xcproj resolves all silent-capture extension files cleanly
{
  const projDir = path.resolve("safari-extension/macos-app/Edgebook Quick Plan");
  const xcprojPath = path.join(projDir, "Edgebook Quick Plan.xcodeproj/project.xcproj");
  const raw = fs.readFileSync(xcprojPath, "utf8");
  assert.equal(/pictures\/local-dev/i.test(raw), false);
  for (const rel of [
    "Edgebook Quick Plan/AppDelegate.swift",
    "Edgebook Quick Plan/ViewController.swift",
    "Edgebook Quick Plan/Base.lproj/Main.storyboard",
    "Edgebook Quick Plan/Info.plist",
    "Edgebook Quick Plan/Resources/Base.lproj/Main.html",
    "Edgebook Quick Plan Extension/SafariWebExtensionHandler.swift",
    "Edgebook Quick Plan Extension/Info.plist",
  ]) {
    assert.ok(fs.existsSync(path.join(projDir, rel)), `Expected Xcode project file to exist: ${rel}`);
  }
  assert.ok(raw.includes("Resources/background.js"));
  assert.ok(raw.includes("Resources/content-relay.js"));
  assert.ok(raw.includes("Resources/dashboard.html"));
  assert.ok(raw.includes("Resources/core"));
  assert.ok(raw.includes("Resources/adapters"));
}

// 7. Step 4 live-update protection & independent entryTime/exitTime resolution
{
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: "flow-out", fieldId: "flow-out", editedManually: false, force: true }), false);
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: "flow-out", fieldId: "flow-in", editedManually: false, force: false }), true);
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: null, fieldId: "flow-out", editedManually: true, force: false }), false);

  const resolved = resolveSnapshotLevels({
    isOpen: false,
    justClosed: true,
    sourceKind: "position",
    direction: "long",
    entryPrice: 27300,
    exitPrice: 27330,
    entryTime: "04:27",
    exitTime: "04:35",
  });
  assert.equal(resolved.entryTime, "04:27");
  assert.equal(resolved.exitTime, "04:35");
}

console.log("[TEST] quick-plan-sync.test.ts passed");
