import { strict as assert } from "node:assert";
import {
  advanceAllRequestsByTimestamp,
  advanceRequestByTimestamp,
  DUPLICATE_WINDOW_MS,
  findDuplicateRequest,
  getRequestStatusLabel,
  markRequestDenied,
  mergePayoutRequestLists,
  PAYOUT_STAGES,
} from "../../src/lib/backtesting/payout-simulator/lifecycle.ts";
import {
  clearSessionRequests,
  getActiveOrPaidCount,
  getDeductedGross,
  loadSessionRequests,
  saveSessionRequestWithStatus,
  saveSessionRequestsBulk,
} from "../../src/lib/backtesting/payout-simulator/storage.ts";
import {
  computeSessionTradeMetrics,
  evaluateSessionEligibility,
} from "../../src/lib/backtesting/payout-simulator/session-engine.ts";
import { getFirmPayoutConfig } from "../../src/lib/backtesting/payout-simulator/configs/index.ts";
import type { SessionPayoutRequest } from "../../src/lib/backtesting/payout-simulator/types.ts";
import { sessionToSummary, type PersistedSession } from "../../src/lib/backtesting/persistence.ts";
import { computePortfolioEconomics } from "../../src/lib/backtesting/firm-analytics.ts";
import type { SimTrade } from "../../src/lib/backtesting/engine/order-engine.ts";

function installMockLocalStorage() {
  const prevWin = (globalThis as Record<string, unknown>).window;
  const store = new Map<string, string>();
  const localStorageMock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  };
  (globalThis as Record<string, unknown>).window = { localStorage: localStorageMock };
  return {
    store,
    restore: () => {
      if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWin;
    },
  };
}

function makeRequest(overrides: Partial<SessionPayoutRequest> = {}): SessionPayoutRequest {
  const now = overrides.createdAtMs ?? 1_700_000_000_000;
  const gross = overrides.grossAmount ?? 50;
  return {
    id: overrides.id ?? `req-${now}`,
    idempotencyKey: overrides.idempotencyKey,
    sessionId: overrides.sessionId ?? "bt_vest_funded_1",
    firmId: overrides.firmId ?? "vest-markets",
    firmName: overrides.firmName ?? "Vest Markets",
    planName: overrides.planName ?? "Instant",
    sizeLabel: overrides.sizeLabel ?? "$500",
    methodId: overrides.methodId ?? "crypto-usdc",
    methodLabel: overrides.methodLabel ?? "Crypto (USDC / USDT)",
    cryptoCurrency: overrides.cryptoCurrency ?? "USDC",
    simulatedAddress: overrides.simulatedAddress ?? "0x1234…abcd",
    grossAmount: gross,
    traderSplitPct: overrides.traderSplitPct ?? 80,
    liveFundSplitPct: overrides.liveFundSplitPct ?? 0,
    firmSplitPct: overrides.firmSplitPct ?? 20,
    traderNetUsd: overrides.traderNetUsd ?? Math.round(gross * 0.8 * 100) / 100,
    liveFundUsd: overrides.liveFundUsd ?? 0,
    firmShareUsd: overrides.firmShareUsd ?? Math.round(gross * 0.2 * 100) / 100,
    balanceBefore: overrides.balanceBefore ?? 824.88,
    balanceAfter: overrides.balanceAfter ?? Math.round((824.88 - gross) * 100) / 100,
    mllBefore: overrides.mllBefore ?? 490,
    mllAfter: overrides.mllAfter ?? 490,
    roomBefore: overrides.roomBefore ?? 334.88,
    roomAfter: overrides.roomAfter ?? Math.round((334.88 - gross) * 100) / 100,
    usualRiskPerTrade: overrides.usualRiskPerTrade ?? 25,
    mood: overrides.mood ?? "calm",
    whyThisAmount: overrides.whyThisAmount ?? "Locking in profit",
    agreedRules: overrides.agreedRules ?? [],
    createdAtMs: now,
    stageDurationsMs: overrides.stageDurationsMs,
    currentStatusIndex: overrides.currentStatusIndex ?? 0,
    statusEnteredAtMs: overrides.statusEnteredAtMs ?? now,
    outcome: overrides.outcome ?? "active",
    denialLabel: overrides.denialLabel ?? null,
    denialReason: overrides.denialReason ?? null,
    statusHistory: overrides.statusHistory ?? [
      { statusId: PAYOUT_STAGES[0]!.id, label: PAYOUT_STAGES[0]!.label, atMs: now },
    ],
  };
}

function makeTrade(id: string, exitTime: number, netPnl: number): SimTrade {
  return {
    id,
    orderId: `ord-${id}`,
    symbol: "BTCUSD",
    side: "buy",
    quantity: 1,
    entryPrice: 60000,
    exitPrice: 60000 + netPnl,
    entryTime: exitTime - 300,
    exitTime,
    stopLoss: null,
    takeProfit: null,
    grossPnl: netPnl,
    commission: 0,
    fees: 0,
    netPnl,
    ticks: netPnl,
    points: netPnl,
    durationSeconds: 300,
    mae: 0,
    mfe: Math.max(0, netPnl),
  };
}

const env = installMockLocalStorage();
try {
  const SESSION_ID = "bt_vest_funded_lifecycle";
  const t0 = 1_750_000_000_000;

  // 1) Refresh mid-review: Requested -> refresh -> Under review -> refresh -> Approved -> Paid, single deduction
  {
    clearSessionRequests(SESSION_ID);
    const req = makeRequest({
      id: "req-refresh-1",
      sessionId: SESSION_ID,
      grossAmount: 50,
      traderNetUsd: 40,
      firmShareUsd: 10,
      createdAtMs: t0,
      statusEnteredAtMs: t0,
      idempotencyKey: "idem-1",
    });

    // Save BEFORE anything else
    const saveRes = saveSessionRequestWithStatus(req);
    assert.equal(saveRes.ok, true, "request saved cleanly to storage");
    let persistedInSession: SessionPayoutRequest[] = [req];

    // Check initial stage
    const loaded = loadSessionRequests(SESSION_ID, persistedInSession);
    assert.equal(loaded.length, 1);
    assert.equal(getRequestStatusLabel(loaded[0]!), "Requested");
    assert.equal(getDeductedGross(loaded), 50, "balance deducted exactly once on submit");

    // Refresh #1 mid-review (at t0 + 6.5s -> Under review)
    const tReview = t0 + PAYOUT_STAGES[0]!.waitMs + 500;
    const step1 = advanceAllRequestsByTimestamp(loadSessionRequests(SESSION_ID, persistedInSession), tReview);
    assert.equal(step1.changed, true);
    assert.equal(step1.requests[0]!.currentStatusIndex, 1);
    assert.equal(getRequestStatusLabel(step1.requests[0]!), "Under review");
    assert.equal(step1.requests[0]!.outcome, "active");
    saveSessionRequestsBulk(SESSION_ID, step1.requests);
    persistedInSession = step1.requests;

    // Balance still deducted exactly once
    assert.equal(getDeductedGross(loadSessionRequests(SESSION_ID, persistedInSession)), 50);

    // Refresh #2 during Approved (at t0 + 14.5s -> Approved)
    const tApproved = t0 + PAYOUT_STAGES[0]!.waitMs + PAYOUT_STAGES[1]!.waitMs + 500;
    const step2 = advanceAllRequestsByTimestamp(loadSessionRequests(SESSION_ID, persistedInSession), tApproved);
    assert.equal(step2.changed, true);
    assert.equal(step2.requests[0]!.currentStatusIndex, 2);
    assert.equal(getRequestStatusLabel(step2.requests[0]!), "Approved");
    assert.equal(step2.requests[0]!.outcome, "active");
    saveSessionRequestsBulk(SESSION_ID, step2.requests);
    persistedInSession = step2.requests;
    assert.equal(getDeductedGross(loadSessionRequests(SESSION_ID, persistedInSession)), 50);

    // Final stage -> Paid (at t0 + 22.5s)
    const tPaid =
      t0 + PAYOUT_STAGES[0]!.waitMs + PAYOUT_STAGES[1]!.waitMs + PAYOUT_STAGES[2]!.waitMs + 500;
    const step3 = advanceAllRequestsByTimestamp(loadSessionRequests(SESSION_ID, persistedInSession), tPaid);
    assert.equal(step3.changed, true);
    assert.equal(step3.requests[0]!.currentStatusIndex, 3);
    assert.equal(getRequestStatusLabel(step3.requests[0]!), "Paid");
    assert.equal(step3.requests[0]!.outcome, "paid");
    assert.equal(step3.requests[0]!.statusHistory.length, 4, "all 4 stages recorded with timestamps");
    assert.deepEqual(
      step3.requests[0]!.statusHistory.map((h) => h.label),
      ["Requested", "Under review", "Approved", "Paid"],
    );
    // Deducted gross remains 50 (never double-counted)
    assert.equal(getDeductedGross(step3.requests), 50);
  }

  // 2) Two payouts in a row + balance math + exceeding remaining available blocked
  {
    const S2 = "bt_vest_two_payouts";
    clearSessionRequests(S2);
    const vestCfg = getFirmPayoutConfig("vest-markets")!;
    const rules = vestCfg.resolveRules({
      planName: "Instant",
      sizeLabel: "$500",
      startingBalance: 500,
      maxDrawdown: 10,
      purchaseSplitPct: null,
      payoutCountCompleted: 0,
      floorAlreadyLocked: false,
    });
    const trades = [
      makeTrade("t1", 1_750_000_100, 200),
      makeTrade("t2", 1_750_000_500, 124.88),
    ];

    // Payout #1: $50
    const req1 = makeRequest({
      id: "req-row-1",
      sessionId: S2,
      grossAmount: 50,
      traderNetUsd: 40,
      firmShareUsd: 10,
      createdAtMs: t0,
      statusEnteredAtMs: t0,
    });
    saveSessionRequestWithStatus(req1);
    const after1 = advanceAllRequestsByTimestamp(loadSessionRequests(S2), t0 + 60_000).requests;
    saveSessionRequestsBulk(S2, after1);
    assert.equal(after1[0]!.outcome, "paid");
    assert.equal(getDeductedGross(after1), 50);
    assert.equal(getActiveOrPaidCount(after1), 1);

    // Check remaining available after Payout #1 ($824.88 - $50 = $774.88 balance, $274.88 available)
    const metricsAfter1 = computeSessionTradeMetrics({
      trades,
      startingBalance: 500,
      currentBalance: 824.88,
      currentEquity: 824.88,
      currentMllFloor: 490,
      floorLocked: false,
      minDayProfitUsd: rules.minDayProfitUsd,
      withdrawnGrossSoFar: getDeductedGross(after1),
    });
    const eligAfter1 = evaluateSessionEligibility({
      rules,
      metrics: metricsAfter1,
      payoutCountCompleted: getActiveOrPaidCount(after1),
      selectedMethod: vestCfg.methods[0] ?? null,
    });
    assert.equal(eligAfter1.eligible, true);
    assert.equal(eligAfter1.withdrawableGrossMax, 274.88);

    // Payout #2: $100 (submitted well after duplicate window)
    const t2 = t0 + 120_000;
    const dupCheck = findDuplicateRequest(after1, {
      sessionId: S2,
      grossAmount: 100,
      methodId: "crypto-usdc",
      nowMs: t2,
    });
    assert.equal(dupCheck, null, "second distinct payout is allowed");

    const req2 = makeRequest({
      id: "req-row-2",
      sessionId: S2,
      grossAmount: 100,
      traderNetUsd: 80,
      firmShareUsd: 20,
      createdAtMs: t2,
      statusEnteredAtMs: t2,
    });
    saveSessionRequestWithStatus(req2);
    const allTwo = loadSessionRequests(S2);
    assert.equal(allTwo.length, 2, "both payouts preserved in history");
    assert.equal(getDeductedGross(allTwo), 150, "cumulative deduction equals $150");
    assert.equal(getActiveOrPaidCount(allTwo), 2);

    // Third payout of $200 exceeds remaining $174.88 -> blocked
    const metricsAfter2 = computeSessionTradeMetrics({
      trades,
      startingBalance: 500,
      currentBalance: 824.88,
      currentEquity: 824.88,
      currentMllFloor: 490,
      floorLocked: false,
      minDayProfitUsd: rules.minDayProfitUsd,
      withdrawnGrossSoFar: getDeductedGross(allTwo),
    });
    const eligAfter2 = evaluateSessionEligibility({
      rules,
      metrics: metricsAfter2,
      payoutCountCompleted: getActiveOrPaidCount(allTwo),
      selectedMethod: vestCfg.methods[0] ?? null,
    });
    assert.equal(eligAfter2.withdrawableGrossMax, 174.88);
    assert.equal(200 > eligAfter2.withdrawableGrossMax, true, "third payout exceeding remaining available is blocked");
  }

  // 3) Double click & duplicate request blocked
  {
    const S3 = "bt_vest_double_click";
    clearSessionRequests(S3);
    const req = makeRequest({
      id: "req-dc-1",
      sessionId: S3,
      grossAmount: 75,
      traderNetUsd: 60,
      firmShareUsd: 15,
      createdAtMs: t0,
      statusEnteredAtMs: t0,
      idempotencyKey: "key-abc-75",
    });
    saveSessionRequestWithStatus(req);
    const existing = loadSessionRequests(S3);

    // Rapid double click 250ms later with same amount/method
    const dupRapid = findDuplicateRequest(existing, {
      sessionId: S3,
      grossAmount: 75,
      methodId: "crypto-usdc",
      nowMs: t0 + 250,
    });
    assert.equal(dupRapid?.id, "req-dc-1", "rapid double-click detected and blocked");

    // Duplicate idempotency key even outside DUPLICATE_WINDOW_MS
    const dupIdem = findDuplicateRequest(existing, {
      sessionId: S3,
      grossAmount: 75,
      methodId: "crypto-usdc",
      idempotencyKey: "key-abc-75",
      nowMs: t0 + DUPLICATE_WINDOW_MS + 10_000,
    });
    assert.equal(dupIdem?.id, "req-dc-1", "duplicate idempotencyKey blocked");

    // Even if duplicate IDs somehow get merged, getDeductedGross deduplicates by ID
    assert.equal(getDeductedGross([req, req]), 75, "duplicate IDs never double-deduct balance");
  }

  // 4) Reopening later (after app restart / cleared localStorage) catches up via saved timestamps
  {
    const S4 = "bt_vest_reopen_later";
    clearSessionRequests(S4);
    const req = makeRequest({
      id: "req-reopen-1",
      sessionId: S4,
      grossAmount: 120,
      traderNetUsd: 96,
      firmShareUsd: 24,
      createdAtMs: t0,
      statusEnteredAtMs: t0,
    });
    // Persist into session fundedStage, then wipe localStorage & memory (simulating cold restart / new device)
    const persistedFromIndexedDbOrDrive: SessionPayoutRequest[] = [req];
    clearSessionRequests(S4);
    env.store.clear();

    // Reopen 10 minutes later
    const tReopen = t0 + 10 * 60_000;
    const recovered = loadSessionRequests(S4, persistedFromIndexedDbOrDrive);
    assert.equal(recovered.length, 1, "request recovered from persisted session even if localStorage cleared");
    const { request: caughtUp, changed } = advanceRequestByTimestamp(recovered[0]!, tReopen);
    assert.equal(changed, true);
    assert.equal(caughtUp.outcome, "paid", "catches up across all elapsed stages to Paid");
    assert.equal(caughtUp.currentStatusIndex, 3);
    assert.equal(caughtUp.statusHistory.length, 4);
    // Deterministic stage transition timestamps based on saved createdAtMs/statusEnteredAtMs
    assert.equal(caughtUp.statusHistory[1]!.atMs, t0 + 6_000);
    assert.equal(caughtUp.statusHistory[2]!.atMs, t0 + 14_000);
    assert.equal(caughtUp.statusHistory[3]!.atMs, t0 + 22_000);

    // Merging older local state with newer session state never regresses status
    const merged = mergePayoutRequestLists([req], [caughtUp]);
    assert.equal(merged.length, 1);
    assert.equal(merged[0]!.outcome, "paid");

    // sessionToSummary reflects persisted payoutRequests
    const dummyPersisted = {
      id: S4,
      config: {
        sessionName: "Vest Funded",
        accountType: "prop",
        startingBalance: 500,
        instrumentSymbol: "BTCUSD",
        instruments: ["BTCUSD"],
        periodStartUtc: "2026-01-01T00:00:00Z",
        periodEndUtc: "2026-01-10T00:00:00Z",
        timeframe: "5m",
        currency: "USD",
      },
      status: "paused",
      clockPosition: 1_750_000_000,
      activeInstrument: "BTCUSD",
      trades: [],
      accountState: {
        startingBalance: 500,
        balance: 824.88,
        netPnl: 324.88,
        winRate: 1,
        totalTrades: 2,
        profitFactor: 99,
        maxDrawdown: 0,
        stage: "funded",
        payouts: [],
      },
      fundedStage: {
        promoted: true,
        promotedAt: 1_750_000_000,
        promotedTradeIndex: 0,
        payouts: [],
        payoutRequests: [caughtUp],
      },
      chartSettings: {},
      drawings: {},
      timeframe: "5m",
      playbackSpeed: 1,
      createdAt: t0,
      updatedAt: tReopen,
    } as unknown as PersistedSession;

    const summary = sessionToSummary(dummyPersisted);
    assert.equal(summary.payoutCount, 1);
    assert.equal(summary.totalWithdrawnNet, 96);
    assert.equal(summary.netPnl, 204.88, "remaining netPnl deducts withdrawn gross");
    assert.equal(summary.endingBalance, 704.88, "endingBalance deducts withdrawn gross");

    // computePortfolioEconomics reflects paid payoutRequests in ROI & firm totals
    const econ = computePortfolioEconomics([
      {
        ...dummyPersisted,
        config: {
          ...dummyPersisted.config,
          purchaseCostUsd: 50,
          propRules: { firmId: "vest-markets", firmName: "Vest Markets", planName: "Instant", sizeLabel: "$500" },
        },
      } as unknown as PersistedSession,
    ]);
    assert.equal(econ.totalGrossPayoutsUsd, 120);
    assert.equal(econ.totalNetPayoutsUsd, 96);
    assert.equal(econ.totalFirmSplitPaidUsd, 24);
    assert.equal(econ.netGainAfterSpendUsd, 46);
    assert.equal(econ.rows[0]!.payoutCount, 1);
    assert.equal(econ.rows[0]!.netPnlUsd, 204.88);
    assert.equal(econ.byFirm[0]!.netPayoutsUsd, 96);
  }

  // 5) Denial / failure stays in history with reason and releases reserved balance
  {
    const S5 = "bt_vest_denied";
    clearSessionRequests(S5);
    const req = makeRequest({
      id: "req-deny-1",
      sessionId: S5,
      grossAmount: 80,
      traderNetUsd: 64,
      firmShareUsd: 16,
      createdAtMs: t0,
      statusEnteredAtMs: t0,
    });
    saveSessionRequestWithStatus(req);
    assert.equal(getDeductedGross(loadSessionRequests(S5)), 80);

    const denied = markRequestDenied(req, {
      label: "Consistency rule exceeded",
      reason: "Best trading day exceeded 40% of total cycle profit.",
      nowMs: t0 + 7_000,
    });
    saveSessionRequestWithStatus(denied);

    const reloaded = loadSessionRequests(S5);
    assert.equal(reloaded.length, 1, "denied request stays permanently in history");
    assert.equal(reloaded[0]!.outcome, "denied");
    assert.equal(reloaded[0]!.denialLabel, "Consistency rule exceeded");
    assert.equal(
      reloaded[0]!.denialReason,
      "Best trading day exceeded 40% of total cycle profit.",
    );
    assert.equal(getDeductedGross(reloaded), 0, "denied request releases reserved balance");
    assert.equal(getActiveOrPaidCount(reloaded), 0);
  }

  console.log("payout-lifecycle.test.ts passed");
} finally {
  env.restore();
}
