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
import { formatNyParts } from "../../src/lib/format.ts";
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

  // 8. Forced poll (Sync button) must NOT clear dismissedPosKey or resurrect dismissed/closed position
  brokerPos = [
    { symbol: "MNQ", side: -1, qty: 1, avgPrice: 27470, unrealizedPl: -41, stopLoss: 27490.5 },
  ];
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv", force: true } as unknown as { source: string; type: string });
  await new Promise((r) => setTimeout(r, 20));
  const afterForce = [...posted].reverse().find((m) => m.type === "tv-state");
  assert.equal(afterForce?.snapshot?.isOpen, false, "forced poll must not resurrect dismissed position");
  assert.equal(afterForce?.snapshot?.pnl ?? null, null, "forced poll must keep dismissed pnl null");

  // 8b. Exact symbol matching, multiple-stop classification, partial-close realized+unrealized P&L, and cross-instrument NQ vs MNQ hedge
  let brokerOrders: Array<Record<string, unknown>> = [];
  let customExecs: Array<Record<string, unknown>> = [];
  fakeWin.TradingView = {
    activeBroker: {
      positions: () => brokerPos,
      orders: () => brokerOrders,
      executions: () => customExecs,
    },
  };

  // Start a new open Long 2 MNQ @ 27300 with protective Sell Stop @ 27280 + separate reverse Sell Stop qty 3 @ 27260 + pending Buy Stop @ 27330
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "reset-tv-trade", dismissCurrent: true });
  brokerPos = [{ symbol: "CME_MINI:MNQ1!", side: 1, qty: 2, avgPrice: 27300, unrealizedPl: 0 }];
  brokerOrders = [
    { id: "o-rev", symbol: "MNQ1!", side: -1, type: 3, stopPrice: 27260, qty: 3, status: 6 }, // unparented oversized reverse entry stop
    { id: "o-sl", symbol: "MNQ1!", side: -1, type: 3, stopPrice: 27280, qty: 2, parentId: "entry-1", status: 6 }, // true protective SL
    { id: "o-add", symbol: "MNQ1!", side: 1, type: 3, stopPrice: 27330, qty: 1, status: 6 }, // pending Buy Stop add
    { id: "o-tp", symbol: "MNQ1!", side: -1, type: 1, limitPrice: 27360, qty: 2, parentId: "entry-1", status: 6 },
  ];
  customExecs = [];
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const multiStopSnap = [...posted].reverse().find((m) => m.type === "tv-state")?.snapshot as Record<string, unknown>;
  assert.equal(multiStopSnap?.stopLoss, 27280, "parented protective Sell Stop must win over unparented Sell Stop entry");
  assert.equal(multiStopSnap?.takeProfit, 27360, "parented Sell Limit must resolve as TP");
  assert.equal(multiStopSnap?.buyStop, 27330, "same-side Buy Stop must stay classified as pending entry stop");

  // Partial close: sell 1 MNQ @ 27320 (realized +40) while 1 MNQ stays open (unrealized +50), PLUS opposite-side NQ hedge (short 1 NQ @ 27340)
  brokerPos = [{ symbol: "CME_MINI:MNQ1!", side: 1, qty: 1, avgPrice: 27300, unrealizedPl: 50 }];
  customExecs = [
    { id: "ex-mnq-1", symbol: "MNQ1!", side: -1, qty: 1, price: 27320, realizedPl: 40, time: Date.now() },
    { id: "ex-nq-hedge", symbol: "CME_MINI:NQ1!", side: -1, qty: 1, price: 27340, time: Date.now() },
  ];
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const partialSnap = [...posted].reverse().find((m) => m.type === "tv-state")?.snapshot as Record<string, unknown>;
  const partialExits = partialSnap?.partialExits as Array<Record<string, unknown>>;
  const linkedHedges = partialSnap?.linkedHedges as Array<Record<string, unknown>>;
  const netExp = partialSnap?.netExposure as Record<string, unknown>;
  assert.equal(partialExits?.length, 1, "only same-symbol MNQ fill belongs in partialExits");
  assert.equal(partialExits?.[0]?.price, 27320);
  assert.equal(partialSnap?.realizedPnl, 40, "realized P&L from partial exit must be preserved while open");
  assert.equal(partialSnap?.unrealizedPnl, 50, "unrealized P&L on remaining 1 MNQ must be preserved");
  assert.equal(partialSnap?.pnl, 90, "total P&L must combine realized + unrealized while open");
  assert.equal(linkedHedges?.length, 1, "cross-instrument NQ execution must be recorded separately in linkedHedges");
  assert.equal(linkedHedges?.[0]?.symbol, "NQ");
  assert.equal(linkedHedges?.[0]?.pointValue, 20);
  assert.equal(netExp?.netDollarPerPoint, -18, "1 MNQ long (+$2/pt) + 1 NQ short (-$20/pt) = -$18/pt");

  // 8c. Positions-only polling (executions omitted) must retain realizedPnl + linkedHedges without double-counting across multiple updates
  customExecs = []; // broker node has positions without executions
  brokerPos = [{ symbol: "CME_MINI:MNQ1!", side: 1, qty: 1, avgPrice: 27300, unrealizedPl: 75 }];
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const posOnly1 = [...posted].reverse().find((m) => m.type === "tv-state")?.snapshot as Record<string, unknown>;
  assert.equal(posOnly1?.realizedPnl, 40, "positions-only update must retain realizedPnl from partial exit");
  assert.equal(posOnly1?.unrealizedPnl, 75, "positions-only update must track live unrealizedPnl");
  assert.equal(posOnly1?.pnl, 115, "total P&L must equal realized (40) + unrealized (75) without double-counting");
  assert.equal((posOnly1?.linkedHedges as unknown[])?.length, 1, "linkedHedges must stay intact on positions-only poll");
  assert.equal((posOnly1?.netExposure as Record<string, unknown>)?.netDollarPerPoint, -18, "netExposure must stay intact on positions-only poll");

  // Repeated positions-only polling at same unrealizedPl must not double-count or emit duplicate changes
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const posOnlyDup = [...posted].reverse().find((m) => m.type === "tv-state")?.snapshot as Record<string, unknown>;
  assert.equal(posOnlyDup?.pnl, 115, "multiple positions-only polls must never double-count P&L");

  // Exact symbol check reverse direction: NQ open must NOT absorb MNQ execution into partialExits!
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "reset-tv-trade", dismissCurrent: true });
  brokerPos = [{ symbol: "CME_MINI:NQ1!", side: 1, qty: 1, avgPrice: 27300, unrealizedPl: 100 }];
  brokerOrders = [];
  customExecs = [
    { id: "ex-mnq-on-nq", symbol: "MNQ1!", side: -1, qty: 1, price: 27310, time: Date.now() + 50 },
  ];
  posted.length = 0;
  postToFakeWin({ source: "edgebook-quick-plan-content", type: "poll-tv" });
  await new Promise((r) => setTimeout(r, 20));
  const nqSnap = [...posted].reverse().find((m) => m.type === "tv-state")?.snapshot as Record<string, unknown>;
  assert.equal((nqSnap?.partialExits as unknown[] | undefined)?.length ?? 0, 0, "MNQ execution must NOT match NQ via substring");
  assert.equal((nqSnap?.linkedHedges as unknown[] | undefined)?.length, 1, "MNQ execution on NQ must be recorded as linkedHedge");
  assert.equal((nqSnap?.netExposure as Record<string, unknown>)?.netDollarPerPoint, 18, "1 NQ long (+$20/pt) + 1 MNQ short (-$2/pt) = +$18/pt");
}

// 9. Overlay peakTracker must never resurrect closed-trade data, force-sync must not send clear-tv-dismiss, and delayed resetToken is rejected
{
  const overlayCode = fs.readFileSync(path.resolve("safari-extension/extension/tradingview-overlay.js"), "utf8");
  const docListeners = new Map<string, Array<(ev: unknown) => void>>();
  const winListeners = new Map<string, Array<(ev: unknown) => void>>();
  const iframePosted: Array<Record<string, unknown>> = [];
  const winPosted: Array<Record<string, unknown>> = [];
  const sess = new Map<string, string>();

  const makeLeaf = (): Record<string, unknown> => ({
    style: { setProperty: () => undefined, removeProperty: () => undefined },
    dataset: {},
    classList: { add: () => undefined, remove: () => undefined, toggle: () => undefined, contains: () => false },
    setAttribute: () => undefined,
    getAttribute: () => null,
    append: () => undefined,
    appendChild: () => undefined,
    prepend: () => undefined,
    replaceChildren: () => undefined,
    remove: () => undefined,
    addEventListener: () => undefined,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }),
    focus: () => undefined,
    blur: () => undefined,
    textContent: "",
    innerHTML: "",
  });
  const leafEl = makeLeaf();
  const makeEl = (): Record<string, unknown> => ({
    ...makeLeaf(),
    querySelector: (sel: string) => {
      if (sel.includes("iframe")) return iframeElObj;
      return leafEl;
    },
    contentWindow: {
      postMessage: (msg: Record<string, unknown>) => {
        iframePosted.push(msg);
      },
    },
  });
  const iframeElObj: Record<string, unknown> = makeEl();

  const fakeDoc: Record<string, unknown> = {
    documentElement: makeEl(),
    body: makeEl(),
    head: makeEl(),
    readyState: "complete",
    createElement: (tag: string) => {
      if (tag.toLowerCase() === "iframe") return iframeElObj;
      return { ...makeEl(), tagName: tag.toUpperCase() };
    },
    createElementNS: (_ns: string, tag: string) => ({ ...makeEl(), tagName: tag.toUpperCase() }),
    createTextNode: () => makeLeaf(),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      const arr = docListeners.get(type) ?? [];
      arr.push(fn);
      docListeners.set(type, arr);
    },
    getElementById: () => null,
  };

  const fakeWin: Record<string, unknown> = {
    location: { pathname: "/chart/abc", href: "https://www.tradingview.com/chart/abc" },
    innerWidth: 1440,
    innerHeight: 900,
    sessionStorage: {
      getItem: (k: string) => sess.get(k) ?? null,
      setItem: (k: string, v: string) => { sess.set(k, v); },
    },
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      const arr = winListeners.get(type) ?? [];
      arr.push(fn);
      winListeners.set(type, arr);
    },
    postMessage: (msg: Record<string, unknown>) => {
      winPosted.push(msg);
    },
    matchMedia: () => ({ matches: true }),
    getComputedStyle: () => ({ color: "", borderColor: "", backgroundColor: "" }),
  };

  const ctx = vm.createContext({
    window: fakeWin,
    document: fakeDoc,
    location: fakeWin.location,
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { platform: "MacIntel", userAgent: "Safari" },
    URLSearchParams,
    Element: function Element() {},
    Node: function Node() {},
    MutationObserver: function MutationObserver() {
      return { observe: () => undefined, disconnect: () => undefined };
    },
    chrome: {
      runtime: {
        id: "edgebook-test-ext",
        sendMessage: (_m: unknown, cb?: (r: unknown) => void) => cb?.({ ok: true }),
        onMessage: { addListener: () => undefined },
      },
      storage: {
        local: { get: (_k: unknown, cb: (r: unknown) => void) => cb?.({}) },
        onChanged: { addListener: () => undefined },
      },
    },
    setInterval: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
  });
  vm.runInContext(overlayCode, ctx);

  const dispatchWinMsg = (origin: string, source: unknown, data: Record<string, unknown>) => {
    for (const fn of winListeners.get("message") ?? []) {
      fn({ origin, source, data });
    }
  };

  // Boot iframe ready and open popup for session jrn-1
  dispatchWinMsg("https://edgebook-journal.vercel.app", fakeWin, {
    source: "edgebook-quick-plan-embed",
    type: "edgebook:hotkey",
    action: "toggle-quick-plan",
  });
  dispatchWinMsg("https://edgebook-journal.vercel.app", fakeWin, {
    source: "edgebook-quick-plan-embed",
    type: "edgebook:bridge-ready",
  });
  dispatchWinMsg("https://edgebook-journal.vercel.app", fakeWin, {
    source: "edgebook-quick-plan-embed",
    type: "edgebook:request-tv-state",
    sessionId: "jrn-1",
  });

  // Deliver verified open position with entryAt timestamp
  const openT0 = Date.now() - 180_000;
  iframePosted.length = 0;
  dispatchWinMsg("https://www.tradingview.com", fakeWin, {
    source: "edgebook-tv-page-bridge",
    type: "tv-state",
    snapshot: {
      instrument: "MNQ1!",
      direction: "short",
      entryPrice: 27350,
      stopLoss: 27373.75,
      takeProfit: 27317.75,
      quantity: 1,
      pnl: -41,
      livePrice: 27370.5,
      entryAt: openT0,
      isOpen: true,
      sourceKind: "position",
      resetToken: 0,
      capturedAt: Date.now(),
    },
  });
  const openMsg = [...iframePosted].reverse().find((m) => m.type === "edgebook:tv-trade-state");
  assert.ok(openMsg, "verified open position must post to iframe");
  assert.equal((openMsg.snapshot as Record<string, unknown>).isOpen, true);
  assert.equal((openMsg.snapshot as Record<string, unknown>).pnl, -41);
  assert.equal(openMsg.sessionId, "jrn-1");

  // Open-to-closed transition with genuine closing fill -> emits ONE justClosed snapshot with actual exitPrice & timestamps
  iframePosted.length = 0;
  const closeT1 = openT0 + 180_000;
  dispatchWinMsg("https://www.tradingview.com", fakeWin, {
    source: "edgebook-tv-page-bridge",
    type: "tv-state",
    snapshot: {
      instrument: "MNQ1!",
      direction: "short",
      entryPrice: 27350,
      exitPrice: 27320,
      partialExits: [{ id: "ex-c1", price: 27320, qty: 1, pnl: 60, at: closeT1, kind: "tp" }],
      pnl: 60,
      realizedPnl: 60,
      entryAt: openT0,
      closedAt: closeT1,
      livePrice: 27320,
      isOpen: false,
      sourceKind: "position",
      resetToken: 0,
      capturedAt: Date.now(),
    },
  });
  const closeMsg = [...iframePosted].reverse().find((m) => m.type === "edgebook:tv-trade-state");
  assert.ok(closeMsg, "open-to-closed transition with exit fill must post once");
  const justClosedSnap = closeMsg.snapshot as Record<string, unknown>;
  assert.equal(justClosedSnap.isOpen, false);
  assert.equal(justClosedSnap.justClosed, true);
  assert.equal(justClosedSnap.exitPrice, 27320);
  assert.equal(justClosedSnap.entryAt, openT0);
  assert.equal(justClosedSnap.closedAt, closeT1);
  const expectedEntryNy = formatNyParts(openT0);
  const expectedExitNy = formatNyParts(closeT1);
  assert.equal(justClosedSnap.entryTime, `${expectedEntryNy.hh}:${expectedEntryNy.mm}`, "entryTime must use actual entryAt NY time");
  assert.equal(justClosedSnap.exitTime, `${expectedExitNy.hh}:${expectedExitNy.mm}`, "exitTime must use actual closedAt NY time");
  assert.notEqual(justClosedSnap.entryTime, justClosedSnap.exitTime, "entryTime and exitTime must not collapse to the same hhmmNow() value");

  // Subsequent flat tick -> peakTracker MUST NOT resurrect previous trade execution fields
  iframePosted.length = 0;
  dispatchWinMsg("https://www.tradingview.com", fakeWin, {
    source: "edgebook-tv-page-bridge",
    type: "tv-state",
    snapshot: {
      instrument: "MNQ1!",
      direction: null,
      entryPrice: null,
      exitPrice: null,
      stopLoss: null,
      takeProfit: null,
      quantity: null,
      pnl: null,
      livePrice: 27360,
      isOpen: false,
      resetToken: 0,
      capturedAt: Date.now(),
    },
  });
  const closedMsg = [...iframePosted].reverse().find((m) => m.type === "edgebook:tv-trade-state");
  assert.ok(closedMsg, "freshly verified no-position must emit to clear Step 4");
  const closedSnap = closedMsg.snapshot as Record<string, unknown>;
  assert.equal(closedSnap.isOpen, false);
  assert.equal(closedSnap.justClosed, false);
  assert.equal(closedSnap.entryPrice, null, "peakTracker must not resurrect entryPrice when flat");
  assert.equal(closedSnap.exitPrice, null, "peakTracker must not resurrect exitPrice on subsequent flat tick");
  assert.equal(closedSnap.stopLoss, null, "peakTracker must not resurrect stopLoss when flat");
  assert.equal(closedSnap.pnl, null, "peakTracker must not resurrect pnl when flat");
  assert.equal((closedSnap.stopHistory as unknown[]).length, 0, "peakTracker must not resurrect stopHistory when flat");

  // 5 consecutive flat polls after close must never duplicate or resurrect closing event
  for (let i = 0; i < 5; i++) {
    iframePosted.length = 0;
    dispatchWinMsg("https://www.tradingview.com", fakeWin, {
      source: "edgebook-tv-page-bridge",
      type: "tv-state",
      snapshot: {
        instrument: "MNQ1!",
        direction: null,
        entryPrice: null,
        exitPrice: null,
        stopLoss: null,
        takeProfit: null,
        quantity: null,
        pnl: null,
        livePrice: 27360 + i,
        isOpen: false,
        resetToken: 0,
        capturedAt: Date.now() + i + 1,
      },
    });
    assert.equal(
      iframePosted.some((m) => (m.snapshot as Record<string, unknown> | undefined)?.justClosed === true),
      false,
      "repeated flat polls must never duplicate justClosed",
    );
  }

  // Case 4: Open position closes WITHOUT an exit fill available -> must NOT emit justClosed or fabricate 0.00 / livePrice
  iframePosted.length = 0;
  dispatchWinMsg("https://www.tradingview.com", fakeWin, {
    source: "edgebook-tv-page-bridge",
    type: "tv-state",
    snapshot: {
      instrument: "MNQ1!",
      direction: "short",
      entryPrice: 27400,
      pnl: 20,
      livePrice: 27390,
      isOpen: true,
      sourceKind: "position",
      resetToken: 0,
      capturedAt: Date.now() + 20,
    },
  });
  iframePosted.length = 0;
  dispatchWinMsg("https://www.tradingview.com", fakeWin, {
    source: "edgebook-tv-page-bridge",
    type: "tv-state",
    snapshot: {
      instrument: "MNQ1!",
      direction: null,
      entryPrice: null,
      exitPrice: null,
      pnl: null,
      livePrice: 27392,
      isOpen: false,
      resetToken: 0,
      capturedAt: Date.now() + 30,
    },
  });
  const closeWithoutFill = [...iframePosted].reverse().find((m) => m.type === "edgebook:tv-trade-state")?.snapshot as Record<string, unknown>;
  assert.ok(closeWithoutFill, "close without fill must emit flat snapshot");
  assert.equal(closeWithoutFill.justClosed, false, "close without verified exit fill must not set justClosed");
  assert.equal(closeWithoutFill.exitPrice, null, "close without fill must keep exitPrice null (never 0.00 or livePrice)");
  assert.equal(closeWithoutFill.exitTime, null, "close without fill must keep exitTime null (never 09:30)");

  // Trade saved -> resetToken advances; delayed snapshot with old resetToken: 0 must be rejected
  dispatchWinMsg("https://edgebook-journal.vercel.app", fakeWin, {
    source: "edgebook-quick-plan-embed",
    type: "edgebook:trade-saved",
  });
  iframePosted.length = 0;
  dispatchWinMsg("https://www.tradingview.com", fakeWin, {
    source: "edgebook-tv-page-bridge",
    type: "tv-state",
    snapshot: {
      instrument: "MNQ1!",
      direction: "short",
      entryPrice: 27350,
      stopLoss: 27373.75,
      pnl: -41,
      isOpen: true,
      resetToken: 0,
      capturedAt: Date.now() + 10,
    },
  });
  assert.equal(
    iframePosted.filter((m) => m.type === "edgebook:tv-trade-state").length,
    0,
    "delayed tv-state from prior resetToken must be rejected by overlay",
  );

  // Force sync for new session jrn-2 must NOT send clear-tv-dismiss
  winPosted.length = 0;
  dispatchWinMsg("https://edgebook-journal.vercel.app", fakeWin, {
    source: "edgebook-quick-plan-embed",
    type: "edgebook:request-tv-state",
    force: true,
    sessionId: "jrn-2",
  });
  assert.equal(
    winPosted.some((m) => m.type === "clear-tv-dismiss"),
    false,
    "force sync must never emit clear-tv-dismiss",
  );
}

// 10. embed-bridge rejects delayed snapshots from prior journal sessions
{
  const embedBridgeSrc = fs.readFileSync(path.resolve("src/lib/embed-bridge.ts"), "utf8");
  const planFlowSrc = fs.readFileSync(path.resolve("src/components/journal/plan-trade-flow.tsx"), "utf8");
  const stopTrailSrc = fs.readFileSync(path.resolve("src/lib/stop-trail.ts"), "utf8");
  assert.ok(embedBridgeSrc.includes("_activeJournalSessionId"), "embed-bridge must filter snapshots by active journal sessionId");
  assert.ok(planFlowSrc.includes("journalSessionRef") && planFlowSrc.includes("resolveStep4SyncAction"), "PlanTradeFlow must enforce sessionId and verified-open rule");
  assert.ok(
    stopTrailSrc.includes('snap.sourceKind === "position"') &&
      stopTrailSrc.includes("resolved.entryPrice !== null") &&
      stopTrailSrc.includes("resolved.direction !== null"),
    "verified open position must require sourceKind==='position', entryPrice, and direction (not P&L or direction alone)",
  );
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

// 11. Clipboard image paste forwarding, text/editable non-interception, and duplicate prevention
{
  const overlayCode = fs.readFileSync(path.resolve("safari-extension/extension/tradingview-overlay.js"), "utf8");
  const winListeners = new Map<string, Array<(ev: unknown) => void>>();
  const iframePosted: Array<Record<string, unknown>> = [];
  const sess = new Map<string, string>();
  class FakeHTMLElement {
    tagName: string;
    isContentEditable: boolean;
    attrs: Record<string, string>;
    constructor(tagName = "DIV", opts?: { editable?: boolean; role?: string }) {
      this.tagName = tagName;
      this.isContentEditable = Boolean(opts?.editable);
      this.attrs = opts?.role ? { role: opts.role } : {};
    }
    getAttribute(k: string) {
      return this.attrs[k] ?? null;
    }
  }
  class FakeFileReader {
    result: string | null = null;
    onload: (() => void) | null = null;
    readAsDataURL(file: { type?: string; size?: number }) {
      this.result = `data:${file.type || "image/png"};base64,ZmFrZQ==`;
      this.onload?.();
    }
  }
  const makeLeaf = (): Record<string, unknown> => ({
    style: { setProperty: () => undefined, removeProperty: () => undefined },
    dataset: {},
    classList: { add: () => undefined, remove: () => undefined, toggle: () => undefined, contains: () => false },
    setAttribute: () => undefined,
    getAttribute: () => null,
    append: () => undefined,
    appendChild: () => undefined,
    prepend: () => undefined,
    replaceChildren: () => undefined,
    remove: () => undefined,
    addEventListener: () => undefined,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 }),
    focus: () => undefined,
    blur: () => undefined,
    textContent: "",
    innerHTML: "",
  });
  const leafEl = makeLeaf();
  const makeEl = (): Record<string, unknown> => ({
    ...makeLeaf(),
    querySelector: (sel: string) => (sel.includes("iframe") ? iframeElObj : leafEl),
    contentWindow: {
      postMessage: (msg: Record<string, unknown>) => {
        iframePosted.push(msg);
      },
    },
  });
  const iframeElObj: Record<string, unknown> = {
    ...makeEl(),
    src: "",
    getAttribute(k: string) {
      return k === "src" ? (this.src || null) : null;
    },
    setAttribute(k: string, v: string) {
      if (k === "src") this.src = v;
    },
  };
  const fakeDoc: Record<string, unknown> = {
    documentElement: makeEl(),
    body: makeEl(),
    head: makeEl(),
    readyState: "complete",
    createElement: (tag: string) => (tag.toLowerCase() === "iframe" ? iframeElObj : { ...makeEl(), tagName: tag.toUpperCase() }),
    createElementNS: (_ns: string, tag: string) => ({ ...makeEl(), tagName: tag.toUpperCase() }),
    createTextNode: () => makeLeaf(),
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: () => undefined,
    getElementById: () => null,
  };
  const fakeWin: Record<string, unknown> = {
    location: { pathname: "/chart/abc", href: "https://www.tradingview.com/chart/abc" },
    innerWidth: 1440,
    innerHeight: 900,
    sessionStorage: {
      getItem: (k: string) => sess.get(k) ?? null,
      setItem: (k: string, v: string) => { sess.set(k, v); },
    },
    addEventListener: (type: string, fn: (ev: unknown) => void) => {
      const arr = winListeners.get(type) ?? [];
      arr.push(fn);
      winListeners.set(type, arr);
    },
    postMessage: () => undefined,
    matchMedia: () => ({ matches: true }),
    getComputedStyle: () => ({ color: "", borderColor: "", backgroundColor: "" }),
  };

  const ctx = vm.createContext({
    window: fakeWin,
    document: fakeDoc,
    location: fakeWin.location,
    innerWidth: 1440,
    innerHeight: 900,
    navigator: { platform: "MacIntel", userAgent: "Safari", onLine: true },
    URLSearchParams,
    HTMLElement: FakeHTMLElement,
    Element: FakeHTMLElement,
    Node: FakeHTMLElement,
    FileReader: FakeFileReader,
    MutationObserver: function MutationObserver() {
      return { observe: () => undefined, disconnect: () => undefined };
    },
    chrome: {
      runtime: {
        id: "edgebook-test-ext",
        sendMessage: (_m: unknown, cb?: (r: unknown) => void) => cb?.({ ok: true }),
        onMessage: { addListener: () => undefined },
      },
      storage: {
        local: { get: (_k: unknown, cb: (r: unknown) => void) => cb?.({}) },
        onChanged: { addListener: () => undefined },
      },
    },
    setInterval: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => undefined,
  });
  vm.runInContext(overlayCode, ctx);

  const dispatchWin = (type: string, ev: Record<string, unknown>) => {
    for (const fn of winListeners.get(type) ?? []) fn(ev);
  };

  // Open Quick Plan & mark iframe ready
  dispatchWin("message", {
    origin: "https://edgebook-journal.vercel.app",
    source: fakeWin,
    data: { source: "edgebook-quick-plan-embed", type: "edgebook:hotkey", action: "toggle-quick-plan" },
  });
  dispatchWin("message", {
    origin: "https://edgebook-journal.vercel.app",
    source: fakeWin,
    data: { source: "edgebook-quick-plan-embed", type: "edgebook:bridge-ready" },
  });

  // 11a. Plain-text paste must NOT be intercepted
  iframePosted.length = 0;
  let textPrevented = false;
  dispatchWin("paste", {
    target: new FakeHTMLElement("DIV"),
    clipboardData: { items: [{ kind: "string", type: "text/plain" }], files: [] },
    preventDefault: () => { textPrevented = true; },
  });
  assert.equal(textPrevented, false, "plain-text paste must never be prevented");
  assert.equal(iframePosted.filter((m) => m.type === "edgebook:captured-screenshot").length, 0);

  // 11b. Image paste inside TradingView editable input must NOT be intercepted
  let editablePrevented = false;
  const imgFile = { size: 12345, type: "image/png", lastModified: 1000 };
  dispatchWin("paste", {
    target: new FakeHTMLElement("INPUT"),
    clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => imgFile }], files: [imgFile] },
    preventDefault: () => { editablePrevented = true; },
  });
  assert.equal(editablePrevented, false, "paste inside TradingView editable field must never be intercepted");
  assert.equal(iframePosted.filter((m) => m.type === "edgebook:captured-screenshot").length, 0);

  // 11c. Image paste on Quick Plan titlebar / TradingView canvas forwards once and deduplicates rapid repeat
  let imgPrevented1 = false;
  let imgPrevented2 = false;
  dispatchWin("paste", {
    target: new FakeHTMLElement("HEADER"),
    clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => imgFile }], files: [imgFile] },
    preventDefault: () => { imgPrevented1 = true; },
  });
  dispatchWin("paste", {
    target: new FakeHTMLElement("HEADER"),
    clipboardData: { items: [{ kind: "file", type: "image/png", getAsFile: () => imgFile }], files: [imgFile] },
    preventDefault: () => { imgPrevented2 = true; },
  });
  assert.equal(imgPrevented1, true, "image paste on Quick Plan chrome must be handled");
  assert.equal(imgPrevented2, true, "rapid duplicate paste must still prevent default");
  assert.equal(
    iframePosted.filter((m) => m.type === "edgebook:captured-screenshot").length,
    1,
    "rapid duplicate image paste must only forward once",
  );

  // 11d. PlanTradeFlow must wire Steps 1-5 paste fallback with ImageUploader yield + dedup + focus restore
  const planFlowSrc = fs.readFileSync(path.resolve("src/components/journal/plan-trade-flow.tsx"), "utf8");
  assert.ok(planFlowSrc.includes("recentEmbedImgRef"), "PlanTradeFlow must deduplicate embedded image attachments");
  assert.ok(planFlowSrc.includes('[data-paste-target="true"]'), "PlanTradeFlow paste fallback must yield when ImageUploader is mounted");
  assert.ok(overlayCode.includes("iframeEl?.focus?.()"), "native capture restore must refocus the iframe");
}

// 12. Xcode project.xcproj must resolve all files within ~/ox-test with zero stale pictures/ox-test paths
{
  const projDir = path.resolve("safari-extension/macos-app/Edgebook Quick Plan");
  const xcprojPath = path.join(projDir, "Edgebook Quick Plan.xcodeproj/project.xcproj");
  const raw = fs.readFileSync(xcprojPath, "utf8");
  assert.equal(/pictures\/ox-test/i.test(raw), false, "project.xcproj must not reference stale pictures/ox-test paths");
  for (const rel of [
    "Edgebook Quick Plan/AppDelegate.swift",
    "Edgebook Quick Plan/ViewController.swift",
    "Edgebook Quick Plan/Base.lproj/Main.storyboard",
    "Edgebook Quick Plan/Info.plist",
    "Edgebook Quick Plan/Resources/Base.lproj/Main.html",
    "Edgebook Quick Plan Extension/SafariWebExtensionHandler.swift",
    "Edgebook Quick Plan Extension/Info.plist",
    "Edgebook Quick Plan Extension/Resources/manifest.json",
    "Edgebook Quick Plan Extension/Resources/background.js",
    "Edgebook Quick Plan Extension/Resources/tradingview-overlay.js",
    "Edgebook Quick Plan Extension/Resources/tv-page-bridge.js",
    "Edgebook Quick Plan Extension/Resources/edgebook-sync.js",
    "Edgebook Quick Plan Extension/Resources/tradingview-overlay.css",
  ]) {
    assert.ok(fs.existsSync(path.join(projDir, rel)), `Expected Xcode project file to exist: ${rel}`);
  }
}

// 13. Step 4 independent entryTime / exitTime state, live-update protection, and persistence
{
  const planFlowSrc = fs.readFileSync(path.resolve("src/components/journal/plan-trade-flow.tsx"), "utf8");
  assert.ok(planFlowSrc.includes('time={entryTime}') && planFlowSrc.includes('timeId="flow-in"'), "Entry TicketCard must bind to entryTime and flow-in");
  assert.ok(planFlowSrc.includes('time={exitTime}') && planFlowSrc.includes('timeId="flow-out"'), "Exit TicketCard must bind to exitTime and flow-out");
  assert.ok(planFlowSrc.includes('fieldId: "flow-in"') && planFlowSrc.includes('fieldId: "flow-out"'), "applyTvSnapshotToFields must guard both flow-in and flow-out");
  assert.ok(planFlowSrc.includes("entryTime: entryTime.trim() || undefined") && planFlowSrc.includes("exitTime: exitTime.trim() || undefined"), "saveTrade must persist both entryTime and exitTime independently");

  // Live update protection: editing/focusing flow-in or flow-out must not overwrite the other or focused field
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: "flow-out", fieldId: "flow-out", editedManually: false, force: true }), false);
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: "flow-out", fieldId: "flow-in", editedManually: false, force: false }), true);
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: null, fieldId: "flow-out", editedManually: true, force: false }), false);
  assert.equal(shouldApplyLiveFieldUpdate({ activeElementId: null, fieldId: "flow-in", editedManually: true, force: false }), false);

  // Snapshot resolution keeps entryTime and exitTime independent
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

  // Draft cache persistence preserves independent entryTime and exitTime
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
      date: "2026-12-02",
      updatedAt: 2000,
      step: "trade",
      thesis: "Sweep",
      emotion: "CALM",
      emotionReason: "",
      newsAnswer: false,
      newsEvents: [],
      thoughts: [{ id: "t1", text: "Note" }],
      watch: [],
      instrument: "MNQ",
      draw: "",
      playbookId: "pb-1",
      ruleStates: {},
      pnl: "150",
      direction: "long",
      tradeDate: "2026-12-02",
      rr: "",
      entryTime: "04:27",
      exitTime: "04:41",
      entryPrice: "27300",
      exitPrice: "27330",
      stopLoss: "27285",
      takeProfit: "27345",
      quantity: "1",
      images: [],
    });
    const restored = loadPlanDraftCache("2026-12-02");
    assert.equal(restored?.entryTime, "04:27");
    assert.equal(restored?.exitTime, "04:41");
  } finally {
    (globalThis as { window?: unknown }).window = prevWin;
  }
}

console.log("[TEST] quick-plan-sync.test.ts passed");
