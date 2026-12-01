import { strict as assert } from "node:assert";
import type { JournalEntry, JournalSettings, TradePlan } from "../../src/lib/types.ts";
import { mergeJournalPayloads, type JournalPayload } from "../../src/lib/services/storage.ts";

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

// 1. Bidirectional pending merge keeps records created on BOTH Quick Plan and Main Website without duplicates
{
  const cloud: JournalPayload = {
    version: 2,
    storedAt: 2000,
    entries: [
      mkEntry("e1", 200, 1500, "p1"), // updated on website
      mkEntry("e2", 350, 1600, "p2"), // added on website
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
      mkEntry("e1", 100, 1200, "p1"), // stale local copy of e1
      mkEntry("e3", 450, 1900, "p3"), // created in Quick Plan offline/pending
    ],
    plans: [
      mkPlan("p1", "Older thesis", 1200),
      mkPlan("p3", "Quick Plan thesis", 1900),
    ],
    dayLogs: [{ date: "2026-11-26", reason: "Holiday", createdAt: 200 }],
    settings: baseSettings,
  };

  const merged = mergeJournalPayloads(localPending, cloud);
  assert.equal(merged.entries.length, 3, "should keep all 3 distinct entries with 0 duplicates");
  assert.equal(merged.entries.find((e) => e.id === "e1")?.pnl, 200, "newer cloud e1 update must win over stale local e1");
  assert.equal(merged.entries.find((e) => e.id === "e2")?.pnl, 350, "website entry e2 must be preserved");
  assert.equal(merged.entries.find((e) => e.id === "e3")?.pnl, 450, "local pending entry e3 must be preserved");

  assert.equal(merged.plans?.length, 3, "should merge all 3 plans without duplicates");
  assert.equal(merged.plans?.find((p) => p.id === "p1")?.thesis, "Updated website thesis");
  assert.equal(merged.plans?.find((p) => p.id === "p3")?.thesis, "Quick Plan thesis");
  assert.equal(merged.dayLogs?.length, 2, "dayLogs from both sides merge by date");
  assert.equal(merged.storedAt, 2000, "newer cloud storedAt must not be cleared when local pending payload omits storedAt");
}

// 2. Local newer edit on same record id wins cleanly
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

// 3. Tombstones prevent deleted entries from being resurrected by stale snapshots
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
  assert.equal(merged.entries.length, 1, "tombstoned entry must stay deleted after merge");
  assert.equal(merged.entries[0]?.id, "e-keep");
  assert.equal(merged.deletedEntryIds?.["e-del"], 2000);
}

// 4. Server Drive folder resolution must include `recordings` subfolder
{
  const fs = await import("node:fs");
  const path = await import("node:path");
  const authedDriveSrc = fs.readFileSync(path.resolve("src/lib/server/authed-drive.ts"), "utf8");
  assert.ok(
    authedDriveSrc.includes('"recordings"'),
    "authed-drive ensureSubfolders must include 'recordings' so video uploads have a valid folderId",
  );
}

console.log("[TEST] quick-plan-sync.test.ts passed");
