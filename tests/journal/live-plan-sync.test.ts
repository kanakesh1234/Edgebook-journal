import assert from "node:assert/strict";
import { emptyDailyBiasAnalysis, resolveDailyBiasConfig } from "../../src/lib/daily-bias";
import {
  mergeLiveDraftEnvelope,
  resolvePendingOnBlur,
  type LiveDraftEnvelope,
  type LivePlanFieldMap,
} from "../../src/lib/live-plan-sync";

function baseFields(overrides: Partial<LivePlanFieldMap> = {}): LivePlanFieldMap {
  return {
    thesis: "",
    dailyBias: emptyDailyBiasAnalysis(resolveDailyBiasConfig(undefined)),
    setupQuality: null,
    emotion: "",
    emotionReason: "",
    watch: [],
    instrument: "MNQ",
    draw: "",
    playbookId: "",
    ruleStates: {},
    pnl: "",
    direction: null,
    tradeDate: "2026-12-11",
    rr: "",
    entryTime: "",
    exitTime: "",
    entryPrice: "",
    exitPrice: "",
    stopLoss: "",
    takeProfit: "",
    quantity: "1",
    maxProfit: "",
    maxLoss: "",
    exitReason: null,
    profitLeftReasonKey: null,
    profitLeftReason: "",
    ...overrides,
  };
}

// 1. Remote newer update merges cleanly into unfocused local fields
{
  const local = baseFields({ thesis: "Old plan", emotion: "calm" });
  const incoming: LiveDraftEnvelope = {
    v: 1,
    opId: "qp:1:1000",
    rev: 1,
    date: "2026-12-11",
    sourceId: "qp-1",
    origin: "overlay",
    sentAt: 2000,
    fields: { thesis: "New NY AM plan", emotion: "fomo", emotionReason: "Chased breakout", instrument: "NQ" },
    fieldTimestamps: { thesis: 2000, emotion: 2000, emotionReason: 2000, instrument: 2000 },
    fieldWriters: { thesis: "qp-1", emotion: "qp-1", emotionReason: "qp-1", instrument: "qp-1" },
  };
  const res = mergeLiveDraftEnvelope({
    localFields: local,
    localTimestamps: { thesis: 1000, emotion: 1000 },
    localWriters: { thesis: "site-1", emotion: "site-1" },
    localSourceId: "site-1",
    focusedField: null,
    pendingRemote: {},
    incoming,
  });
  assert.equal(res.patch.thesis, "New NY AM plan");
  assert.equal(res.patch.emotion, "fomo");
  assert.equal(res.patch.emotionReason, "Chased breakout");
  assert.equal(res.patch.instrument, "NQ");
  assert.equal(res.conflicts.length, 2);
}

// 2. Focus-lock: NEVER overwrite the field the user is currently typing in; merge on blur
{
  const local = baseFields({ thesis: "User is actively typing here" });
  const incoming: LiveDraftEnvelope = {
    v: 1,
    opId: "qp:2:5000",
    rev: 2,
    date: "2026-12-11",
    sourceId: "qp-1",
    origin: "overlay",
    sentAt: 5000,
    fields: { thesis: "Remote thesis edit", instrument: "ES" },
    fieldTimestamps: { thesis: 5000, instrument: 5000 },
    fieldWriters: { thesis: "qp-1", instrument: "qp-1" },
  };
  const res = mergeLiveDraftEnvelope({
    localFields: local,
    localTimestamps: { thesis: 4500 },
    localWriters: { thesis: "site-1" },
    localSourceId: "site-1",
    focusedField: "thesis",
    pendingRemote: {},
    incoming,
  });
  // Unfocused field merges immediately, focused field is deferred
  assert.equal(res.patch.instrument, "ES");
  assert.equal(res.patch.thesis, undefined);
  assert.equal(res.nextPending.thesis?.value, "Remote thesis edit");

  // On blur, remote timestamp (5000) > local timestamp (4500) -> remote wins & conflict flagged
  const blurRes = resolvePendingOnBlur({
    field: "thesis",
    localValue: "User is actively typing here",
    localTs: 4500,
    localWriter: "site-1",
    pending: res.nextPending.thesis,
  });
  assert.equal(blurRes.applyValue, "Remote thesis edit");
  assert.equal(blurRes.conflict?.winner, "remote");
  assert.equal(blurRes.conflict?.field, "thesis");

  // If user kept typing until ts=5500 (> remote 5000), local wins on blur!
  const blurLocalWins = resolvePendingOnBlur({
    field: "thesis",
    localValue: "User finished typing later",
    localTs: 5500,
    localWriter: "site-1",
    pending: res.nextPending.thesis,
  });
  assert.equal(blurLocalWins.applyValue, undefined);
  assert.equal(blurLocalWins.conflict?.winner, "local");
}

// 3. Same-second concurrent edit (Last-Write-Wins + conflict surfaced)
{
  const local = baseFields({ thesis: "Site edit" });
  const incoming: LiveDraftEnvelope = {
    v: 1,
    opId: "qp:3:10500",
    rev: 3,
    date: "2026-12-11",
    sourceId: "qp-1",
    origin: "overlay",
    sentAt: 10500,
    fields: { thesis: "Overlay edit" },
    fieldTimestamps: { thesis: 10500 },
    fieldWriters: { thesis: "qp-1" },
  };
  const res = mergeLiveDraftEnvelope({
    localFields: local,
    localTimestamps: { thesis: 10200 },
    localWriters: { thesis: "site-1" },
    localSourceId: "site-1",
    focusedField: null,
    pendingRemote: {},
    incoming,
  });
  assert.equal(res.patch.thesis, "Overlay edit");
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0]?.field, "thesis");
  assert.equal(res.conflicts[0]?.winner, "remote");
}

console.log("PASS tests/journal/live-plan-sync.test.ts");
