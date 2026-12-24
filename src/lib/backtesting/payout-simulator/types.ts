export type VerificationStatus = "verified" | "unverified";

export type StepKind = "eligibility" | "amount" | "method" | "review" | "status";

export interface FirmStepDef {
  kind: StepKind;
  label: string;
  subtitle?: string;
}

export interface FirmMethodDef {
  id: string;
  label: string;
  description: string;
  minUsd?: number;
  minPctOfAccount?: number;
  status: VerificationStatus;
  /** True when the method supports selecting a simulated cryptocurrency & pasting a dummy wallet address. */
  isCrypto?: boolean;
  supportedCurrencies?: { id: string; label: string; network: string; sampleAddress: string }[];
}

export interface FirmStatusDef {
  id: string;
  label: string;
  description: string;
  waitMs: number;
  waitLabel: string;
}

export interface RealBreachOption {
  id: string;
  label: string;
  reason: string;
}

export interface SessionTradeMetrics {
  startingBalance: number;
  balance: number;
  equity: number;
  netProfit: number;
  cycleProfit: number;
  tradingDays: number;
  qualifyingDays: number;
  bestSingleDayProfit: number;
  worstSingleDayLoss: number;
  consistencyPct: number | null;
  currentMllFloor: number;
  floorLocked: boolean;
  dailyPnlByDate: Record<string, number>;
  tradeCount: number;
  avgLossUsd: number;
}

export interface ResolvedFirmPlanRules {
  firmId: string;
  firmName: string;
  planId: string;
  planName: string;
  sizeLabel: string;
  startingBalance: number;
  initialMaxDrawdown: number;
  initialMllFloor: number;
  mllAfterPayout: number;
  mllAfterPayoutNote: string;
  mllLocksOnPayout: boolean;
  traderSplitPct: number;
  liveFundSplitPct: number;
  liveFundCapUsd: number | null;
  firmSplitPct: number;
  splitSourceNote: string;
  bufferAboveStart: number;
  keepBufferOnWithdrawal: boolean;
  minPayoutGross: number;
  minPayoutNote: string;
  maxPayoutGross: number | null;
  maxPayoutPctOfProfit: number | null;
  minProfitGoal: number;
  minQualifyingDays: number;
  minDayProfitUsd: number;
  consistencyPct: number | null;
  consistencyExactIsOver: boolean;
  minCalendarDaysBetween: number;
  payoutWindowLabel: string;
  processingLabel: string;
  processingStatus: VerificationStatus;
  requiresFlatAccount: boolean;
  requiresFlatStatus: VerificationStatus;
  maxSimPayouts: number | null;
  lifetimeCapUsd: number | null;
  sourceUrl: string;
  checkedDate: string;
  unverifiedNotes: string[];
  denialOptions: RealBreachOption[];
}

export interface FirmPayoutConfigDef {
  firmId: string;
  firmName: string;
  verified: boolean;
  checkedDate: string;
  sourceUrl: string;
  steps: FirmStepDef[];
  methods: FirmMethodDef[];
  statuses: FirmStatusDef[];
  resolveRules: (input: {
    planName: string;
    sizeLabel: string;
    startingBalance: number;
    maxDrawdown: number;
    purchaseSplitPct: number | null;
    payoutCountCompleted: number;
    floorAlreadyLocked: boolean;
  }) => ResolvedFirmPlanRules;
}

export interface PayoutCheckItem {
  id: string;
  label: string;
  current: string;
  required: string;
  passed: boolean;
  verified: boolean;
  note?: string;
}

export interface SessionEligibility {
  eligible: boolean;
  blockingReasons: string[];
  checks: PayoutCheckItem[];
  withdrawableGrossMin: number;
  withdrawableGrossMax: number;
}

export interface PayoutMathPreview {
  grossAmount: number;
  traderNetUsd: number;
  liveFundUsd: number;
  firmShareUsd: number;
  balanceAfter: number;
  mllAfter: number;
  roomLeft: number;
  wouldBreach: boolean;
  belowBuffer: boolean;
  warnUnderUsualRisk: boolean;
  riskTradesLeft: number;
  safeRisk10Pct: number;
  safeRisk20Pct: number;
  lockTriggersOnThisPayout: boolean;
}

export type PayoutMood = "calm" | "confident" | "anxious" | "impatient" | "relieved";

export interface PayoutStageDef {
  id: string;
  label: string;
  description: string;
  waitMs: number;
  waitLabel: string;
}

export interface SessionPayoutRequest {
  id: string;
  /** Optional client idempotency key to block double-clicks and duplicate requests. */
  idempotencyKey?: string;
  sessionId: string;
  firmId: string;
  firmName: string;
  planName: string;
  sizeLabel: string;
  methodId: string;
  methodLabel: string;
  cryptoCurrency?: string;
  simulatedAddress?: string;
  grossAmount: number;
  traderSplitPct: number;
  liveFundSplitPct: number;
  firmSplitPct: number;
  traderNetUsd: number;
  liveFundUsd: number;
  firmShareUsd: number;
  balanceBefore: number;
  balanceAfter: number;
  mllBefore: number;
  mllAfter: number;
  roomBefore: number;
  roomAfter: number;
  usualRiskPerTrade: number;
  mood: PayoutMood;
  whyThisAmount: string;
  agreedRules: string[];
  createdAtMs: number;
  /** Optional per-stage wait durations (ms) for Requested -> Under review -> Approved -> Paid. */
  stageDurationsMs?: number[];
  /** Index into PAYOUT_STAGES (0=Requested, 1=Under review, 2=Approved, 3=Paid) */
  currentStatusIndex: number;
  statusEnteredAtMs: number;
  outcome: "active" | "paid" | "denied";
  denialLabel: string | null;
  denialReason: string | null;
  statusHistory: { statusId: string; label: string; atMs: number }[];
}
