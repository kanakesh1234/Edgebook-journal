import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import type { JournalEntry, JournalSettings, TradePlan } from "../../src/lib/types.ts";
import {
  clearAllDraftCaches,
  clearPlanDraftCache,
  loadPlanDraftCache,
  mergeJournalPayloads,
  savePlanDraftCache,
  type JournalPayload,
} from "../../src/lib/services/storage.ts";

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
  const authedDriveSrc = fs.readFileSync(path.resolve("src/lib/server/authed-drive.ts"), "utf8");
  assert.ok(
    authedDriveSrc.includes('"recordings"'),
    "authed-drive ensureSubfolders must include 'recordings' so video uploads have a valid folderId",
  );
}

// 5. Clearing all draft caches wipes any in-progress Step 4 plan draft immediately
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
    assert.equal(loadPlanDraftCache("2026-12-01")?.pnl, "-41");

    clearAllDraftCaches();
    assert.equal(loadPlanDraftCache("2026-12-01"), null, "clearAllDraftCaches must delete Step 4 draft completely");
    clearPlanDraftCache();
    assert.equal(loadPlanDraftCache("2026-12-01"), null);
  } finally {
    (globalThis as { window?: unknown }).window = prevWin;
  }
}

// 6. MAIN-world tv-page-bridge resets unconditionally even when isOpen was true and blocks stale trade resurrection
{
  const bridgeCode = fs.readFileSync(path.resolve("safari-extension/extension/tv-page-bridge.js"), "utf8");
  const listeners = new Map<string, Array<(ev: { source?: unknown; data?: unknown }) => void>>();
  const posted: Array<{ source?: string; type?: string; snapshot?: Record<string, unknown> }> = [];
  const sess = new Map<string, string>();
  const origFetch = async () => ({ ok: false });
  const postToFakeWin = (msg: { source?: string; type?: string; dismissCurrent?: boolean; snapshot?: Record<string, unknown> }) => {
    posted.push(msg);
    if (msg.source === "edgebook-quick-plan-content") {
      for (const fn of listeners.get("message") ?? []) {
        fn({ source: fakeWin, data: msg });
      }
    }
  };
  const fakeWin: Record<string, unknown> = {
    fetch: origFetch,
    sessionStorage: {
      getItem: (k: string) => sess.get(k) ?? null,
      setItem: (k: string, v: string) => { sess.set(k, v); },
    },
    addEventListener: (type: string, fn: (ev: { source?: unknown; data?: unknown }) => void) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    postMessage: postToFakeWin,
    _exposed_chartWidgetCollection: null,
  };
  const ctx = vm.createContext({
    window: fakeWin,
    document: {
      readyState: "complete",
      querySelectorAll: () => [],
      addEventListener: () => undefined,
    },
    XMLHttpRequest: { prototype: { open: () => undefined, send: () => undefined } },
    setInterval: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
  });
  vm.runInContext(bridgeCode, ctx);

  // Inject an open short trade via TradingView broker positions API probe
  let brokerPos: Array<Record<string, unknown>> = [
    { symbol: "MNQ", side: -1, qty: 1, avgPrice: 27470, unrealizedPl: -41, stopLoss: 27490.5 },
  ];
  const brokerExecs: Array<Record<string, unknown>> = [
    { id: "ex-1", symbol: "MNQ", side: 1, qty: 1, price: 27490.5, realizedPl: -41, time: Date.now() },
  ];
  fakeWin.TradingView = {
    activeBroker: {
      positions: () => brokerPos,
      orders: () => [],
      executions: () => brokerExecs,
    },
  };

  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const beforeReset = [...posted].reverse().find((m) => m.type === "tv-state");
  assert.equal(beforeReset?.snapshot?.isOpen, true);
  assert.equal(beforeReset?.snapshot?.pnl, -41);

  // Simulate user closing popup with red cross mark EVEN while TV still reports that dismissed trade
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "reset-tv-trade", dismissCurrent: true });
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const afterReset = [...posted].reverse().find((m) => m.type === "tv-state");
  assert.equal(afterReset?.snapshot?.isOpen, false, "reset-tv-trade must clear cachedState even when isOpen was true");
  assert.equal(afterReset?.snapshot?.pnl, null, "dismissed position P&L must not resurrect on subsequent poll");
  assert.equal(afterReset?.snapshot?.entryPrice, null, "dismissed entry price must not resurrect on subsequent poll");

  // Also ensure a closed historical execution does not come back when TV goes flat
  brokerPos = [];
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const afterFlat = [...posted].reverse().find((m) => m.type === "tv-state");
  assert.equal(afterFlat?.snapshot?.pnl ?? null, null, "historical dismissed execution must stay suppressed");
}

// 7. Embed shell and overlay must wire fresh discard handshake
{
  const embedPage = fs.readFileSync(path.resolve("src/app/embed/plan-trade/page.tsx"), "utf8");
  const embedBridge = fs.readFileSync(path.resolve("src/lib/embed-bridge.ts"), "utf8");
  const overlaySrc = fs.readFileSync(path.resolve("safari-extension/extension/tradingview-overlay.js"), "utf8");
  assert.ok(embedPage.includes("flowKey"), "EmbedPlanTradeShell must remount PlanTradeFlow fresh on reset");
  assert.ok(embedPage.includes("edgebook:discard-done"), "EmbedPlanTradeShell must acknowledge discard completion");
  assert.ok(embedBridge.includes("eb_fresh") && embedBridge.includes("clearAllDraftCaches"), "embed-bridge must wipe draft caches on eb_fresh and discard");
  assert.ok(overlaySrc.includes("needsFreshEmbedBoot") && overlaySrc.includes("eb_fresh"), "overlay discardAndClose must arm eb_fresh backup");
}

console.log("[TEST] quick-plan-sync.test.ts passed");
