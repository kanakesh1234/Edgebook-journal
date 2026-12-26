import { strict as assert } from "node:assert";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { maxWindowDays, planChunks, safeBatchDays, splitWindow } from "../../src/lib/backtesting/data/timeframes.ts";
import { planJournalReplay } from "../../src/lib/backtesting/journal-replay.ts";
import { isJournalReplay, saveBacktestSession } from "../../src/lib/backtesting/persistence.ts";
import { useBacktest } from "../../src/lib/backtesting/store.ts";
import { mergeJournalPayloads, type JournalPayload } from "../../src/lib/services/storage.ts";
import { purgeTradeTraces } from "../../src/lib/cleanup.ts";
import { syncAiBrainMemory } from "../../src/lib/ai-brain.ts";
import { emptyBrain } from "../../src/lib/minato/brain-ml.ts";
import { defaultSettings, type JournalEntry, type JournalSettings } from "../../src/lib/types.ts";
import { buildExtensionZip, EXTENSION_BROWSERS, minifyCss, minifyJs } from "../../src/lib/server/extension-zip.ts";
import { generateBashScript, generatePowerShellScript, mergeCliBundles, type ExportBundle } from "../../src/lib/server/cli-bridge-scripts.ts";

// 1. Full-year 335-day 1m slicing: every slice <= maxWindowDays & <= 40 LSE chunks
{
  const start = "2026-01-01T00:00:00.000Z";
  const end = "2026-12-01T23:59:00.000Z";
  const slices = splitWindow(start, end, "1m");
  assert.ok(slices.length >= 11 && slices.length <= 13, `335 days at 1m splits into ${slices.length} slices`);
  for (const s of slices) {
    const sSec = Math.floor(Date.parse(s.startUtc) / 1000);
    const eSec = Math.floor(Date.parse(s.endUtc) / 1000);
    const days = (eSec - sSec) / 86400;
    assert.ok(days <= maxWindowDays("1m"), `slice ${days}d must be <= 31d`);
    const chunks = planChunks(sSec, eSec, "1m");
    assert.ok(chunks.length > 0 && chunks.length <= 40, `slice chunks (${chunks.length}) must stay <= 40`);
  }
  assert.equal(safeBatchDays("1h"), 3650);
  assert.equal(splitWindow(start, end, "1h").length, 1);
}

// 1b. Binary-search replay progression works across large candle arrays
{
  const t0 = 1_767_225_600; // 2026-01-01T00:00:00Z
  const bars = Array.from({ length: 5000 }, (_, i) => ({
    time: t0 + i * 60,
    open: 20000 + i * 0.25,
    high: 20005 + i * 0.25,
    low: 19995 + i * 0.25,
    close: 20002 + i * 0.25,
    volume: 10,
  }));
  useBacktest.getState().initSession({
    sessionName: "Full year test",
    instrumentSymbol: "NQ",
    instruments: ["NQ"],
    sessionId: "new-york",
    accountType: "personal",
    startingBalance: 50000,
    currency: "USD",
    periodStartUtc: new Date(t0 * 1000).toISOString(),
    periodEndUtc: new Date((t0 + 5000 * 60) * 1000).toISOString(),
    timeframe: "1m",
  });
  useBacktest.getState().setCandleData("NQ", bars);
  useBacktest.setState({ currentTime: bars[0].time, status: "paused" });
  useBacktest.getState().updateVisibleCandles();
  assert.equal(useBacktest.getState().candleData["NQ"].length, 1);
  useBacktest.getState().advanceTo(bars[2500].time);
  assert.equal(useBacktest.getState().currentTime, bars[2500].time);
  assert.equal(useBacktest.getState().candleData["NQ"].length, 2501);
  useBacktest.getState().stepBack();
  assert.equal(useBacktest.getState().currentTime, bars[2499].time);
  useBacktest.getState().reset();
}

// 2. Journal replay (both trade and day modes) never saves to persistence
{
  const tradePlan = planJournalReplay(
    { id: "e1", date: "2026-10-01", pnl: 100, rr: 1, instrument: "NQ", direction: "long", setup: "", notes: "", images: [], entryTime: "09:31", createdAt: 0, updatedAt: 0 } as JournalEntry,
    { startingBalance: 10000, currency: "USD" },
  );
  const dayPlan = planJournalReplay(
    { id: "e2", date: "2026-10-01", pnl: 100, rr: 1, instrument: "NQ", direction: "long", setup: "", notes: "", images: [], createdAt: 0, updatedAt: 0 } as JournalEntry,
    { startingBalance: 10000, currency: "USD" },
  );
  assert.ok(tradePlan.ok && isJournalReplay({ config: tradePlan.config }));
  assert.ok(dayPlan.ok && isJournalReplay({ config: dayPlan.config }));
  // Calling saveBacktestSession for a journal replay must return immediately without throwing (even in Node without indexedDB)
  await saveBacktestSession({
    id: "bt_replay_test",
    config: dayPlan.ok ? dayPlan.config : ({} as never),
    status: "paused",
    clockPosition: 0,
    activeInstrument: "NQ",
    trades: [],
    accountState: {} as never,
    chartSettings: {} as never,
    drawings: {},
    timeframe: "1m",
    playbackSpeed: 1,
    createdAt: 0,
    updatedAt: 0,
  });
}

// 3. Deletion permanence across JournalPayload merge, AI brain, and CLI bridge
{
  const settings = defaultSettings();
  const baseEntry: JournalEntry = {
    id: "e_del", date: "2026-10-01", pnl: -200, rr: -1, instrument: "NQ", direction: "long",
    setup: "ORB", notes: "chased extended candle fomo", images: [], createdAt: 100, updatedAt: 100,
  };
  const liveEntry: JournalEntry = { ...baseEntry, id: "e_keep", notes: "clean" };
  const sWithMem: JournalSettings = {
    ...settings,
    playbook: [{ id: "su_del", name: "Deleted Setup", version: 1, rules: [], createdAt: 100, updatedAt: 100 }],
    challenges: [{ id: "ch_del", name: "Deleted Challenge", startingBalance: 50000, targetBalance: 53000, maxDrawdown: 2000, createdAt: 100 }],
    aiBrain: syncAiBrainMemory([baseEntry, liveEntry], [], []),
  };
  sWithMem.aiBrain!.minato = {
    ...emptyBrain(),
    memory: {
      v: 1,
      items: {
        "ep:e_del": {
          id: "ep:e_del", kind: "episodic", topic: "emotion", text: "tilted", short: "tilted",
          stance: "fact", polarity: "risk", status: "hypothesis", confidence: 0.7, n: 1, against: 0,
          evidence: [{ entryId: "e_del", date: "2026-10-01" }], tags: [], links: ["e_del"],
          origin: "journal", firstSeen: 100, lastSeen: 100, lastReinforced: 100, log: [],
        },
      },
      rejected: {}, gaps: [], coverage: { trades: 1, withProcess: 0 }, cursor: { sig: "abc", day: "2026-10-01" }, updatedAt: 100,
    },
  };

  const cleaned = purgeTradeTraces(new Set(["e_del"]), sWithMem, [
    { id: "pl_del", date: "2026-10-01", status: "executed", linkedTradeId: "e_del", thesis: "", rules: [], createdAt: 100, updatedAt: 100 },
  ]);
  assert.equal(cleaned.settings.aiBrain?.minato?.memory?.items["ep:e_del"], undefined, "episodic memory of deleted trade must be purged");
  const rebuiltBrain = syncAiBrainMemory([liveEntry], [], [], cleaned.settings.aiBrain);
  assert.equal(rebuiltBrain.learnedVocabulary["fomo"], undefined, "vocabulary from deleted trade must not linger");

  const cloud: JournalPayload = {
    entries: [baseEntry, liveEntry],
    plans: [{ id: "pl_del", date: "2026-10-01", status: "planned", thesis: "", rules: [], createdAt: 100, updatedAt: 100 }],
    dayLogs: [{ date: "2026-10-02", reason: "No setup", createdAt: 100 }],
    settings: sWithMem,
  };
  const local: JournalPayload = {
    entries: [liveEntry],
    plans: [],
    dayLogs: [],
    settings: { ...settings, playbook: [], challenges: [] },
    deletedEntryIds: { e_del: 200 },
    deletedPlanIds: { pl_del: 200 },
    deletedDayLogs: { "2026-10-02": 200 },
    deletedSetupIds: { su_del: 200 },
    deletedChallengeIds: { ch_del: 200 },
  };
  const merged = mergeJournalPayloads(local, cloud);
  assert.deepEqual(merged.entries.map((e) => e.id), ["e_keep"]);
  assert.equal(merged.plans?.length, 0);
  assert.equal(merged.dayLogs?.length, 0);
  assert.equal(merged.settings.playbook?.length, 0);
  assert.equal(merged.settings.challenges?.length, 0);

  const driveB: ExportBundle = { entries: [liveEntry], challenges: [], plans: [], dayLogs: [], storedAt: 500, deletedEntryIds: { e_del: 400 }, createdAt: 500 };
  const staleMemB: ExportBundle = { entries: [baseEntry, liveEntry], challenges: [], plans: [], dayLogs: [], createdAt: 300 };
  const mergedCli = mergeCliBundles(driveB, staleMemB);
  assert.deepEqual(mergedCli?.entries.map((e) => e.id), ["e_keep"], "CLI merge must never resurrect deleted entries");
}

// 4. Extension minifier & per-browser ZIPs
{
  const extDir = path.resolve("safari-extension/extension");
  for (const jsFile of [
    "background.js",
    "content-relay.js",
    "edgebook-sync.js",
    "dashboard.js",
    "core/event-model.js",
    "core/trade-builder.js",
    "core/psychology-engine.js",
    "core/post-exit-tracker.js",
    "core/trade-analytics.js",
    "core/journal-writer.js",
    "adapters/tradingview-adapter.js",
    "adapters/vestmarkets-adapter.js",
  ]) {
    const raw = fs.readFileSync(path.join(extDir, jsFile), "utf8");
    const min = minifyJs(raw);
    assert.ok(min.length < raw.length, `${jsFile} should be smaller after minification`);
    // Verify minified JS is 100% syntactically valid
    new vm.Script(min, { filename: jsFile });
  }

  for (const browser of EXTENSION_BROWSERS) {
    const { filename, bytes } = buildExtensionZip(browser);
    assert.equal(filename, `edgebook-quick-plan-${browser}.zip`);
    assert.equal(bytes[0], 0x50);
    assert.equal(bytes[1], 0x4b);
    const str = bytes.toString("latin1");
    assert.ok(!str.includes(".DS_Store"), `${browser} zip must exclude .DS_Store`);
    assert.ok(!str.includes("offscreen.js"), `${browser} zip must exclude unused offscreen.js`);
    assert.ok(str.includes("core/post-exit-tracker.js"), `${browser} zip must include core/post-exit-tracker.js`);
    assert.ok(str.includes("core/trade-analytics.js"), `${browser} zip must include core/trade-analytics.js`);
    if (browser !== "safari") {
      assert.ok(bytes.byteLength < 150_000, `${browser} zip (${bytes.byteLength} B) must stay compact (< 150 KB)`);
    }
  }

  // Verify dashboard CSS minification preserves selectors cleanly
  const rawCss = fs.readFileSync(path.join(process.cwd(), "safari-extension", "extension", "dashboard.css"), "utf8");
  const minCss = minifyCss(rawCss);
  assert.ok(
    minCss.includes(".trade-row-card") && minCss.includes(".eb-card"),
    "minifyCss must preserve dashboard selectors",
  );

  const chromeBytes = buildExtensionZip("chrome").bytes;
  const nameIdx = chromeBytes.indexOf("edgebook-quick-plan-chrome/manifest.json");
  assert.ok(nameIdx > 0);
  const compSize = chromeBytes.readUInt32LE(nameIdx - 12);
  const method = chromeBytes.readUInt16LE(nameIdx - 22);
  const nameLen = chromeBytes.readUInt16LE(nameIdx - 4);
  const extraLen = chromeBytes.readUInt16LE(nameIdx - 2);
  const dataStart = nameIdx + nameLen + extraLen;
  const rawPayload = chromeBytes.subarray(dataStart, dataStart + compSize);
  const manifestText = (method === 8 ? zlib.inflateRawSync(rawPayload) : rawPayload).toString("utf8");
  const manifestJson = JSON.parse(manifestText) as { background?: { service_worker?: string } };
  assert.equal(manifestJson.background?.service_worker, "background.js");
}

// 5. Cross-platform CLI bridge scripts (bash + Windows PowerShell)
{
  const bundle: ExportBundle = {
    entries: [{
      id: "e1", date: "2026-10-01", pnl: 250, rr: 1.5, instrument: "NQ", direction: "long",
      setup: "ORB", notes: "test '@ here-string safety $HOME", images: [], createdAt: 100, updatedAt: 100,
    }],
    challenges: [],
    plans: [],
    dayLogs: [],
    createdAt: 100,
  };
  const ps1 = generatePowerShellScript("https://edgebook.trade", bundle, "?t=abc");
  assert.ok(ps1.includes("Write-EbFile"), "PowerShell script uses Write-EbFile");
  assert.ok(ps1.includes("sync.ps1") && ps1.includes("view.cmd") && ps1.includes("view.js"));
  assert.ok(ps1.includes("format=ps1"));

  const sh = generateBashScript("https://edgebook.trade", bundle, "?t=abc");
  assert.ok(sh.includes("#!/usr/bin/env bash") && sh.includes("sync.sh") && sh.includes("view.sh"));
}

console.log("full-year-and-updates tests passed");
