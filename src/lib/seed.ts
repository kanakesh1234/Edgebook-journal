import type {
  Challenge,
  DisciplineRulesConfig,
  FeeLedgerEntry,
  JournalEntry,
  NoTradeLog,
  PlaybookSetup,
  PreTradeChecklistItem,
  SetupQuality,
  TradeDirection,
  TradePlan,
} from "./types";
import type { DailyBiasRead, LabeledValue, LiquiditySide, SmtDirection } from "./daily-bias";
import type { MacroEventFamily, MacroImpact, MacroRelation, TradeMacroContext } from "./macro-news";
import type { BacktestSessionSummary } from "./backtesting/types";
import { classifyNySessionFromMinutes } from "./daily-bias";

/* ------------------------------------------------------------------ */
/*  Deterministic PRNG & Rounding Helpers                             */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function snapTick(price: number, tickSize: number): number {
  return round2(Math.round(price / tickSize) * tickSize);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatHHMM(totalMinutes: number): string {
  const m = ((Math.floor(totalMinutes) % 1440) + 1440) % 1440;
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

function formatHoldDuration(minutes: number): string {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))}m`;
  const h = Math.floor(minutes / 60);
  const rem = Math.round(minutes % 60);
  return rem > 0 ? `${h}h ${rem}m` : `${h}h`;
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Build a deterministic epoch ms from YYYY-MM-DD + NY minutes-from-midnight (EST/EDT approximated as UTC-5). */
function nyDateTimeMs(dateStr: string, minutesFromMidnight: number): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  const h = Math.floor(minutesFromMidnight / 60);
  const min = Math.floor(minutesFromMidnight % 60);
  return Date.UTC(y!, (m ?? 1) - 1, d ?? 1, h + 5, min, 0, 0);
}

/* ------------------------------------------------------------------ */
/*  Instrument Specifications (Exact Futures Economics)               */
/* ------------------------------------------------------------------ */

interface DemoInstrument {
  symbol: string;
  rawSymbol: string;
  pointValue: number;
  tickSize: number;
  basePrice: number;
  typicalRiskPts: number;
  feePerContract: number;
}

const INSTRUMENTS: DemoInstrument[] = [
  { symbol: "MNQ", rawSymbol: "CME_MINI:MNQ1!", pointValue: 2, tickSize: 0.25, basePrice: 21420, typicalRiskPts: 22, feePerContract: 1.24 },
  { symbol: "MES", rawSymbol: "CME_MINI:MES1!", pointValue: 5, tickSize: 0.25, basePrice: 5985, typicalRiskPts: 8.5, feePerContract: 1.24 },
  { symbol: "NQ", rawSymbol: "CME_MINI:NQ1!", pointValue: 20, tickSize: 0.25, basePrice: 21435, typicalRiskPts: 14, feePerContract: 4.6 },
  { symbol: "ES", rawSymbol: "CME_MINI:ES1!", pointValue: 50, tickSize: 0.25, basePrice: 5990, typicalRiskPts: 5.5, feePerContract: 4.6 },
  { symbol: "MGC", rawSymbol: "COMEX:MGC1!", pointValue: 10, tickSize: 0.1, basePrice: 2684, typicalRiskPts: 5.0, feePerContract: 1.6 },
];

const CHECKLIST_TEMPLATES: string[] = [
  "9:33 AM rule — no entry before 9:33 AM EST",
  "HTF liquidity sweep confirmed",
  "1M SMT or displacement CISD present",
  "Stop loss placed beyond invalidation",
  "Inside NY Kill Zone & within daily risk cap",
];

const DEMO_PLAYBOOK: PlaybookSetup[] = [
  {
    id: "demo-pb-sweep-fvg",
    name: "NY Open Sweep + FVG",
    color: "#E5A93C",
    purpose: "Capture post-9:30 manipulation sweeps into clean 1m/5m FVG displacement.",
    strategy: "Wait for London or premarket H/L sweep after 9:33 AM NY, enter on FVG retest.",
    minRR: 2.0,
    sessions: ["NY Opening", "NY Kill Zone"],
    instruments: ["MNQ", "NQ", "MES"],
    active: true,
    stage: "live",
    version: 3,
    createdAt: Date.now() - 120 * 86400_000,
    updatedAt: Date.now() - 5 * 86400_000,
  },
  {
    id: "demo-pb-smt-ifvg",
    name: "1M SMT + IFVG Reversal",
    color: "#34D399",
    purpose: "Fade failed expansion runs when NQ/ES diverge at key HTF liquidity.",
    strategy: "Confirm 1M body SMT between NQ and ES, enter on inverted FVG closure.",
    minRR: 2.2,
    sessions: ["NY Kill Zone"],
    instruments: ["MNQ", "MES", "ES"],
    active: true,
    stage: "live",
    version: 2,
    createdAt: Date.now() - 110 * 86400_000,
    updatedAt: Date.now() - 10 * 86400_000,
  },
  {
    id: "demo-pb-breaker",
    name: "London H/L Breaker",
    color: "#60A5FA",
    purpose: "Ride continuation after London session liquidity is swept and reclaimed.",
    strategy: "Identify CISD through opposing order block and enter on breaker retest.",
    minRR: 1.8,
    sessions: ["Premarket", "NY Opening"],
    instruments: ["MES", "ES", "MGC"],
    active: true,
    stage: "live",
    version: 2,
    createdAt: Date.now() - 100 * 86400_000,
    updatedAt: Date.now() - 14 * 86400_000,
  },
  {
    id: "demo-pb-sb",
    name: "Silver Bullet Continuation",
    color: "#A78BFA",
    purpose: "10:00–11:00 AM NY continuation into opposing session draw on liquidity.",
    strategy: "Enter first clean 1m FVG aligned with 15M/1H trend after 10:00 AM macro.",
    minRR: 1.5,
    sessions: ["Post-Opening"],
    instruments: ["MNQ", "MES", "MGC"],
    active: true,
    stage: "testing",
    version: 1,
    createdAt: Date.now() - 80 * 86400_000,
    updatedAt: Date.now() - 8 * 86400_000,
  },
];

/* ------------------------------------------------------------------ */
/*  Bundle Interface                                                  */
/* ------------------------------------------------------------------ */

export interface DemoAnalyticsBundle {
  entries: JournalEntry[];
  plans: TradePlan[];
  dailyPlans: Record<string, TradePlan>;
  dayLogs: NoTradeLog[];
  challenges: Challenge[];
  activeChallenge: Challenge;
  feeLedger: FeeLedgerEntry[];
  playbook: PlaybookSetup[];
  disciplineRules: DisciplineRulesConfig;
  replaySessions: BacktestSessionSummary[];
  startingEquity: number;
  targetEquity: number;
  maxDrawdown: number;
}

/* ------------------------------------------------------------------ */
/*  Helper: Build Rich Structured Daily Bias Plan                     */
/* ------------------------------------------------------------------ */

function buildDemoPlan(
  date: string,
  challengeId: string,
  setup: PlaybookSetup,
  quality: SetupQuality,
  rand: () => number,
  isDisciplinedDay: boolean,
): TradePlan {
  const bullish = rand() < 0.56;
  const biasOpt: LabeledValue = bullish
    ? { id: "bullish", label: "Bullish" }
    : rand() < 0.82
      ? { id: "bearish", label: "Bearish" }
      : { id: "neutral", label: "Neutral" };

  const phasePool: LabeledValue[] = [
    { id: "expansion", label: "Expansion" },
    { id: "retracement", label: "Retracement" },
    { id: "reversal", label: "Reversal" },
    { id: "consolidation", label: "Consolidation" },
  ];
  const marketPhase = phasePool[Math.floor(rand() * phasePool.length)]!;

  const largeDirRoll = rand();
  const largeDir: SmtDirection =
    largeDirRoll < 0.42
      ? "bullish"
      : largeDirRoll < 0.74
        ? "bearish"
        : largeDirRoll < 0.86
          ? "developing"
          : "none";

  const tfPool: LabeledValue[] = [
    { id: "4h", label: "4H" },
    { id: "1h", label: "1H" },
    { id: "15m", label: "15M" },
  ];
  const pairPool: LabeledValue[] = [
    { id: "nq_es", label: "NQ / ES" },
    { id: "nq_ym", label: "NQ / YM" },
    { id: "es_ym", label: "ES / YM" },
  ];
  const pair = pairPool[Math.floor(rand() * pairPool.length)]!;
  const largeTf = tfPool[Math.floor(rand() * tfPool.length)]!;

  const smallDirRoll = rand();
  const smallDir: SmtDirection =
    smallDirRoll < 0.44
      ? "bullish"
      : smallDirRoll < 0.76
        ? "bearish"
        : "none";
  const smallType = smallDir === "none" ? null : rand() < 0.62 ? ("body" as const) : ("wick" as const);

  const liqSide: LiquiditySide = bullish ? "ssl" : "bsl";
  const liqRefs =
    liqSide === "ssl"
      ? [
          { id: "pdl", label: "PDL", status: { id: "swept", label: "Swept" } },
          { id: "london_low", label: "London Low", status: { id: "swept", label: "Swept" } },
          { id: "asian_low", label: "Asian Low", status: { id: "unswept", label: "Unswept" } },
        ]
      : [
          { id: "pdh", label: "PDH", status: { id: "swept", label: "Swept" } },
          { id: "london_high", label: "London High", status: { id: "swept", label: "Swept" } },
          { id: "asian_high", label: "Asian High", status: { id: "unswept", label: "Unswept" } },
        ];
  const pickedLiq = [liqRefs[Math.floor(rand() * liqRefs.length)]!];

  const pdPool: LabeledValue[] = [
    { id: "fvg", label: "FVG" },
    { id: "ifvg", label: "IFVG" },
    { id: "ob", label: "OB" },
    { id: "breaker", label: "Breaker Block" },
  ];
  const pickedPd = pdPool[Math.floor(rand() * pdPool.length)]!;

  const structPool: LabeledValue[] = [
    { id: "cisd", label: "CISD" },
    { id: "mss", label: "MSS" },
    { id: "bos", label: "BOS" },
    { id: "displacement", label: "Displacement" },
  ];
  const po3Pool: LabeledValue[] = [
    { id: "manipulation", label: "Manipulation" },
    { id: "distribution", label: "Distribution" },
    { id: "accumulation", label: "Accumulation" },
  ];
  const sessionPool: LabeledValue[] = [
    { id: "ny_open_930", label: "9:30 NY Open" },
    { id: "judas_swing", label: "Judas Swing" },
    { id: "ny_am", label: "NY AM" },
    { id: "news_830", label: "8:30 News / Data" },
  ];

  const htfDir: LabeledValue = bullish ? { id: "bullish", label: "Bullish" } : { id: "bearish", label: "Bearish" };
  const mixedHtf = rand() < 0.28;
  const altDir: LabeledValue = bullish ? { id: "bearish", label: "Bearish" } : { id: "bullish", label: "Bullish" };

  const read: DailyBiasRead = {
    dailyBias: biasOpt,
    marketPhase,
    largeSmt: {
      direction: largeDir,
      timeframe: largeDir === "none" ? null : largeTf,
      pair: largeDir === "none" ? null : pair,
      status: largeDir === "bullish" || largeDir === "bearish" ? (rand() < 0.72 ? "confirmed" : "valid") : null,
      developingStatus: largeDir === "developing" ? "forming_at_level" : null,
    },
    smallSmt: {
      direction: smallDir,
      timeframe: "1M",
      smtType: smallType,
      pair: smallDir === "none" ? null : pair,
      outcome: smallDir === "none" ? null : rand() < 0.78 ? "respected" : "invalidated",
    },
    liquiditySide: liqSide,
    liquidity: pickedLiq,
    pdArrays: [
      {
        id: pickedPd.id,
        label: pickedPd.label,
        direction: bullish ? "bullish" : "bearish",
        state: rand() < 0.76 ? "fresh" : "mitigated",
        zone: bullish ? "discount" : "premium",
        timeframeTier: rand() < 0.55 ? "htf" : "ltf",
      },
    ],
    nyManipulation: {
      expectedDirection: bullish ? { id: "downside", label: "Downside" } : { id: "upside", label: "Upside" },
      expectedTarget: { id: pickedLiq[0]!.id, label: pickedLiq[0]!.label },
      observedStatus: { id: "complete", label: "Manipulation complete" },
    },
    timeframes: {
      h4: htfDir,
      h1: htfDir,
      m15: mixedHtf ? altDir : htfDir,
    },
    structureTags: [structPool[Math.floor(rand() * structPool.length)]!],
    dealingZone: bullish ? { id: "discount", label: "Discount" } : { id: "premium", label: "Premium" },
    po3: po3Pool[Math.floor(rand() * po3Pool.length)]!,
    sessionTags: [sessionPool[Math.floor(rand() * sessionPool.length)]!],
    firstPfvg: {
      direction: rand() < 0.18 ? "none" : bullish ? "bullish" : "bearish",
      anchor: { id: "ny_930_1m", label: "9:30 NY Open (1m)" },
      status: rand() < 0.72 ? "respected" : "inverted",
    },
    delivery: {
      drawOnLiquidity: bullish ? "Previous Day High / London High" : "Previous Day Low / London Low",
      primaryTarget: bullish ? "External BSL +1.5σ" : "External SSL -1.5σ",
      invalidation: bullish ? "15M close below NY opening sweep low" : "15M close above NY opening sweep high",
    },
  };

  const ts = nyDateTimeMs(date, 9 * 60 + 10);
  const emotion: TradePlan["emotionalState"] = isDisciplinedDay
    ? (["CALM", "FOCUSED", "CONFIDENT"] as const)[Math.floor(rand() * 3)]!
    : (["FOMO", "FRUSTRATED", "ANXIOUS"] as const)[Math.floor(rand() * 3)]!;

  return {
    id: `demo-plan-${date}`,
    date,
    challengeId,
    playbookId: setup.id,
    playbookName: setup.name,
    playbookVersion: setup.version,
    setupQuality: quality,
    killZone: "NY Kill Zone",
    instrument: "MNQ",
    bias: bullish ? "long" : "short",
    thesis: `${biasOpt.label} ${marketPhase.label} targeting ${read.delivery?.drawOnLiquidity}`,
    dailyBias: {
      v: 1,
      current: read,
      initialSnapshot: {
        read,
        capturedAt: ts,
        session: classifyNySessionFromMinutes(9 * 60 + 10, ts),
      },
      updatedAt: ts,
    },
    emotionalState: emotion,
    maxLoss: 600,
    rules: CHECKLIST_TEMPLATES.map((label) => ({
      label,
      state: isDisciplinedDay ? "ready" : "waiting",
    })),
    status: "executed",
    createdAt: ts,
    updatedAt: ts,
  };
}

/* ------------------------------------------------------------------ */
/*  Helper: Build Realistic Macro News Association (~35% of trades)   */
/* ------------------------------------------------------------------ */

const MACRO_EVENTS_CATALOG: Array<{
  name: string;
  impact: MacroImpact;
  family: MacroEventFamily;
  time: string;
  timeLabel: string;
}> = [
  { name: "US Core CPI m/m", impact: "High", family: "CPI", time: "08:30", timeLabel: "08:30 AM NY" },
  { name: "FOMC Rate Decision", impact: "High", family: "FOMC / Fed", time: "14:00", timeLabel: "02:00 PM NY" },
  { name: "Non-Farm Payrolls", impact: "High", family: "NFP / Payrolls", time: "08:30", timeLabel: "08:30 AM NY" },
  { name: "US Core PPI m/m", impact: "High", family: "PPI", time: "08:30", timeLabel: "08:30 AM NY" },
  { name: "Initial Jobless Claims", impact: "Medium", family: "Jobless Claims", time: "08:30", timeLabel: "08:30 AM NY" },
  { name: "ISM Services PMI", impact: "High", family: "ISM / PMI", time: "10:00", timeLabel: "10:00 AM NY" },
  { name: "US Retail Sales m/m", impact: "Medium", family: "Retail Sales", time: "08:30", timeLabel: "08:30 AM NY" },
];

function buildMacroContext(
  date: string,
  instrument: string,
  entryMin: number,
  exitMin: number,
  rand: () => number,
): TradeMacroContext | undefined {
  if (rand() > 0.36) return undefined;

  const ev = MACRO_EVENTS_CATALOG[Math.floor(rand() * MACRO_EVENTS_CATALOG.length)]!;
  const relRoll = rand();
  let relation: MacroRelation;
  let deltaMinutes: number;

  if (relRoll < 0.42) {
    relation = "pre_entry";
    deltaMinutes = 45 + Math.floor(rand() * 35);
  } else if (relRoll < 0.68) {
    relation = "close_pre_entry";
    deltaMinutes = 4 + Math.floor(rand() * 10);
  } else if (relRoll < 0.88) {
    relation = "during_trade";
    deltaMinutes = Math.max(2, Math.floor((exitMin - entryMin) * 0.45));
  } else {
    relation = "post_exit";
    deltaMinutes = 8 + Math.floor(rand() * 18);
  }

  return {
    evaluatedAt: nyDateTimeMs(date, entryMin),
    timezone: "America/New_York",
    instrument,
    relevantCurrencies: ["USD"],
    primaryRelation: relation,
    hasTradeWindowNews: relation !== "post_exit",
    events: [
      {
        eventId: `demo-macro-${date}-${ev.family.toLowerCase().replace(/[^a-z]/g, "")}`,
        name: ev.name,
        currency: "USD",
        impact: ev.impact,
        eventFamily: ev.family,
        date,
        time: ev.time,
        timeLabel: ev.timeLabel,
        relation,
        deltaMinutes,
        windowLabel:
          relation === "during_trade"
            ? `During trade (+${deltaMinutes}m)`
            : relation === "post_exit"
              ? `${deltaMinutes}m after exit`
              : `${deltaMinutes}m before entry`,
        contextNote: `${ev.impact}-impact ${ev.name} (${ev.timeLabel}) around NY session.`,
      },
    ],
    summaryNote: `${ev.impact}-impact ${ev.name} (${ev.timeLabel})`,
  };
}

/* ------------------------------------------------------------------ */
/*  Helper: Build One Mathematically Exact Trade Entry                */
/* ------------------------------------------------------------------ */

interface BuildTradeSpec {
  id: string;
  date: string;
  challengeId: string;
  planId: string;
  setup: PlaybookSetup;
  inst: DemoInstrument;
  direction: TradeDirection;
  entryMin: number;
  holdMin: number;
  gapFromPreviousMs: number | null;
  tradeIndexOfDay: number;
  quality: SetupQuality;
  quantity: number;
  targetOutcome: "win" | "loss" | "breakeven";
  isRuleBreak: boolean;
  /** Optional exact net P&L target for prop breach/pass calibration (will solve exit price cleanly). */
  forceApproxR?: number;
  rand: () => number;
}

function buildExactTrade(spec: BuildTradeSpec): JournalEntry {
  const {
    id,
    date,
    challengeId,
    planId,
    setup,
    inst,
    direction,
    entryMin,
    holdMin,
    gapFromPreviousMs,
    tradeIndexOfDay,
    quality,
    quantity,
    targetOutcome,
    isRuleBreak,
    forceApproxR,
    rand,
  } = spec;

  const dirSign = direction === "long" ? 1 : -1;
  const pv = inst.pointValue;
  const ts = inst.tickSize;

  // Drift base price slightly so each trade has realistic distinct levels
  const entryPrice = snapTick(inst.basePrice + (rand() - 0.5) * inst.typicalRiskPts * 8, ts);
  const initialRiskPts = snapTick(inst.typicalRiskPts * (0.8 + rand() * 0.45), ts);
  const initialSl = snapTick(entryPrice - dirSign * initialRiskPts, ts);
  const plannedRR = round2(2.0 + Math.floor(rand() * 3) * 0.5); // 2.0, 2.5, or 3.0
  const initialTp = snapTick(entryPrice + dirSign * initialRiskPts * plannedRR, ts);

  const entryTimeMs = nyDateTimeMs(date, entryMin);
  const exitMin = entryMin + holdMin;
  const exitTimeMs = nyDateTimeMs(date, exitMin);
  const timeInTradeMs = Math.max(60_000, exitTimeMs - entryTimeMs);

  // Determine optional scale-in (adds +1 contract)
  const wantScaleIn = quantity >= 2 && rand() < 0.22;
  const initialQty = wantScaleIn ? quantity - 1 : quantity;
  const addQty = wantScaleIn ? 1 : 0;
  const totalQuantity = initialQty + addQty;

  const scaleInIsConviction = wantScaleIn && !isRuleBreak && targetOutcome === "win";
  const scaleInDeltaPts = wantScaleIn
    ? snapTick((scaleInIsConviction ? 0.55 : -0.45) * initialRiskPts, ts)
    : 0;
  const scaleInPrice = snapTick(entryPrice + dirSign * scaleInDeltaPts, ts);
  const averageEntry = wantScaleIn
    ? snapTick((entryPrice * initialQty + scaleInPrice * addQty) / totalQuantity, ts)
    : entryPrice;

  const initialRiskMoney = round2(initialRiskPts * totalQuantity * pv);

  // Determine realized points from averageEntry
  let targetR: number;
  if (forceApproxR != null) {
    targetR = forceApproxR;
  } else if (targetOutcome === "breakeven") {
    targetR = round2((rand() - 0.5) * 0.08);
  } else if (targetOutcome === "win") {
    const rChoices = quality === "A+" ? [2.1, 2.6, 3.2, 3.8] : quality === "A" ? [1.5, 2.0, 2.5, 3.0] : [0.9, 1.3, 1.7];
    targetR = rChoices[Math.floor(rand() * rChoices.length)]! + (rand() - 0.5) * 0.25;
  } else {
    targetR = isRuleBreak ? -(1.25 + rand() * 0.65) : -(0.78 + rand() * 0.25);
  }

  // Optional partial exit on multi-contract trades
  const wantPartial = totalQuantity >= 2 && targetOutcome !== "loss" && rand() < 0.44;
  const partialQty = wantPartial ? Math.max(1, Math.floor(totalQuantity / 2)) : 0;
  const remainderQty = totalQuantity - partialQty;

  const isFearPartial = wantPartial && (isRuleBreak || rand() < 0.28);
  const partialR = isFearPartial ? 0.38 + rand() * 0.22 : 1.05 + rand() * 0.45;
  const partialPts = snapTick(initialRiskPts * partialR, ts);
  const partialPrice = snapTick(averageEntry + dirSign * partialPts, ts);
  const partialFees = round2(partialQty * inst.feePerContract);
  const partialGross = round2((partialPrice - averageEntry) * dirSign * partialQty * pv);

  const remainderPts = snapTick(initialRiskPts * targetR, ts);
  const finalExitPrice = snapTick(averageEntry + dirSign * remainderPts, ts);
  const remainderGross = round2((finalExitPrice - averageEntry) * dirSign * remainderQty * pv);

  const grossPnl = round2(partialGross + remainderGross);
  const fees = round2(totalQuantity * inst.feePerContract);
  const netPnl = round2(grossPnl - fees);
  const rMultiple = initialRiskMoney > 0 ? round2(netPnl / initialRiskMoney) : 0;

  // MFE & MAE mathematically guaranteed to envelope realized excursion
  const realizedPtsFromAvg = (finalExitPrice - averageEntry) * dirSign;
  const extraFavPts = snapTick(initialRiskPts * (targetOutcome === "win" ? 0.25 + rand() * 0.55 : 0.2 + rand() * 0.45), ts);
  const extraAdvPts = snapTick(initialRiskPts * (targetOutcome === "loss" ? 0.08 + rand() * 0.18 : 0.18 + rand() * 0.42), ts);

  const mfePoints = snapTick(Math.max(0.5, realizedPtsFromAvg + extraFavPts, wantPartial ? partialPts : 0), ts);
  const maePoints = snapTick(Math.max(0.5, -realizedPtsFromAvg + extraAdvPts), ts);
  const mfeMoney = round2(mfePoints * totalQuantity * pv);
  const maeMoney = round2(maePoints * totalQuantity * pv);
  const mfePrice = snapTick(averageEntry + dirSign * mfePoints, ts);
  const maePrice = snapTick(averageEntry - dirSign * maePoints, ts);

  // SL & TP modifications
  const slModifications: NonNullable<JournalEntry["execution"]>["slModifications"] = [];
  const tpModifications: NonNullable<JournalEntry["execution"]>["tpModifications"] = [];
  let currentSl = initialSl;
  let prevActionMs = entryTimeMs;

  if (isRuleBreak && targetOutcome === "loss" && rand() < 0.72) {
    // Widened stop loss — classic discipline breach
    const moveMs = entryTimeMs + Math.round(timeInTradeMs * 0.35);
    const widenedSl = snapTick(initialSl - dirSign * initialRiskPts * 0.5, ts);
    slModifications.push({
      oldPrice: currentSl,
      newPrice: widenedSl,
      fromPrice: currentSl,
      toPrice: widenedSl,
      tsMs: moveMs,
      tsUtc: new Date(moveMs).toISOString(),
      tsLocal: formatHHMM(entryMin + Math.round(holdMin * 0.35)),
      marketPrice: snapTick(entryPrice - dirSign * initialRiskPts * 0.72, ts),
      trailed: false,
      widened: true,
      positionRelativeToEntry: "widened",
      positionBand: "BEYOND_ENTRY",
      distancePoints: round2(Math.abs(widenedSl - currentSl)),
      distanceDollars: round2(Math.abs(widenedSl - currentSl) * totalQuantity * pv),
      distanceR: -0.5,
      rProgressAtMove: -0.72,
      hasTpAtMove: true,
      progressTowardTpPct: -30,
      timeSinceEntryMs: moveMs - entryTimeMs,
      timeGapSincePrevMs: null,
    });
    currentSl = widenedSl;
    prevActionMs = moveMs;
  } else if (targetOutcome === "win" || targetOutcome === "breakeven") {
    // Move to breakeven
    const beMs = entryTimeMs + Math.round(timeInTradeMs * 0.32);
    slModifications.push({
      oldPrice: currentSl,
      newPrice: averageEntry,
      fromPrice: currentSl,
      toPrice: averageEntry,
      tsMs: beMs,
      tsUtc: new Date(beMs).toISOString(),
      tsLocal: formatHHMM(entryMin + Math.round(holdMin * 0.32)),
      marketPrice: snapTick(averageEntry + dirSign * initialRiskPts * 0.9, ts),
      trailed: true,
      widened: false,
      positionRelativeToEntry: "breakeven",
      positionBand: "AT_BREAK_EVEN",
      lockedPoints: 0,
      lockedR: 0,
      lockedDollars: 0,
      distancePoints: round2(Math.abs(averageEntry - currentSl)),
      distanceDollars: round2(Math.abs(averageEntry - currentSl) * totalQuantity * pv),
      distanceR: 1.0,
      rProgressAtMove: 0.9,
      hasTpAtMove: true,
      progressTowardTpPct: Math.round((0.9 / plannedRR) * 100),
      timeSinceEntryMs: beMs - entryTimeMs,
      timeGapSincePrevMs: null,
    });
    currentSl = averageEntry;
    prevActionMs = beMs;

    // Trail into profit on bigger winners
    if (targetOutcome === "win" && rMultiple >= 1.8 && rand() < 0.65) {
      const trailMs = entryTimeMs + Math.round(timeInTradeMs * 0.66);
      const lockedPts = snapTick(initialRiskPts * 1.0, ts);
      const trailedSl = snapTick(averageEntry + dirSign * lockedPts, ts);
      slModifications.push({
        oldPrice: currentSl,
        newPrice: trailedSl,
        fromPrice: currentSl,
        toPrice: trailedSl,
        tsMs: trailMs,
        tsUtc: new Date(trailMs).toISOString(),
        tsLocal: formatHHMM(entryMin + Math.round(holdMin * 0.66)),
        marketPrice: snapTick(averageEntry + dirSign * initialRiskPts * 1.65, ts),
        trailed: true,
        widened: false,
        positionRelativeToEntry: "profit_locked",
        positionBand: "IN_PROFIT",
        lockedPoints: lockedPts,
        lockedR: 1.0,
        lockedDollars: round2(lockedPts * remainderQty * pv),
        distancePoints: lockedPts,
        distanceDollars: round2(lockedPts * remainderQty * pv),
        distanceR: 1.0,
        rProgressAtMove: 1.65,
        hasTpAtMove: true,
        progressTowardTpPct: Math.round((1.65 / plannedRR) * 100),
        timeSinceEntryMs: trailMs - entryTimeMs,
        timeGapSincePrevMs: trailMs - prevActionMs,
      });
      currentSl = trailedSl;
      prevActionMs = trailMs;
    }
  }

  let finalTp = initialTp;
  if (targetOutcome === "win" && rMultiple > plannedRR * 0.95 && rand() < 0.35) {
    const tpMs = entryTimeMs + Math.round(timeInTradeMs * 0.58);
    const extendedTp = snapTick(initialTp + dirSign * initialRiskPts * 0.5, ts);
    tpModifications.push({
      oldPrice: initialTp,
      newPrice: extendedTp,
      fromPrice: initialTp,
      toPrice: extendedTp,
      tsMs: tpMs,
      tsUtc: new Date(tpMs).toISOString(),
      tsLocal: formatHHMM(entryMin + Math.round(holdMin * 0.58)),
      distancePoints: round2(Math.abs(extendedTp - initialTp)),
      timeSinceEntryMs: tpMs - entryTimeMs,
      timeGapSincePrevMs: tpMs - prevActionMs,
    });
    finalTp = extendedTp;
  }

  // Build partials array
  const partials: NonNullable<JournalEntry["execution"]>["partials"] = [];
  if (wantPartial && partialQty > 0) {
    const pMs = entryTimeMs + Math.round(timeInTradeMs * (isFearPartial ? 0.28 : 0.52));
    const runnerDiffPts = round2((finalExitPrice - partialPrice) * dirSign);
    const runnerDiffDollars = round2(runnerDiffPts * partialQty * pv);
    const runnerDiffR = initialRiskPts > 0 ? round2(runnerDiffPts / initialRiskPts) : null;
    partials.push({
      partialNumber: 1,
      label: "Partial 1",
      price: partialPrice,
      level: partialPrice,
      qty: partialQty,
      tsMs: pMs,
      tsUtc: new Date(pMs).toISOString(),
      tsLocal: formatHHMM(entryMin + Math.round(holdMin * (isFearPartial ? 0.28 : 0.52))),
      points: partialPts,
      pnl: round2(partialGross - partialFees),
      lockedPnl: round2(partialGross - partialFees),
      rAtTime: round2(partialR),
      pctOfPositionClosed: Math.round((partialQty / totalQuantity) * 100),
      fees: partialFees,
      atKeyLevel: !isFearPartial,
      liquiditySweep: !isFearPartial && rand() < 0.55,
      plannedLevel: !isFearPartial,
      progressTowardTpPct: Math.round((partialR / plannedRR) * 100),
      timeSinceEntryMs: pMs - entryTimeMs,
      classification: isFearPartial ? "FEAR" : rand() < 0.78 ? "PLANNED" : "NEUTRAL",
      classificationLabel: isFearPartial ? "Fear partial" : "Planned partial",
      classificationEvidence: isFearPartial
        ? "Closed early before 0.6R without hitting structure."
        : "Trimmed at planned internal liquidity level.",
      runnerComparison: {
        runnerExitPrice: finalExitPrice,
        runnerDiffPoints: runnerDiffPts,
        runnerDiffDollars,
        runnerDiffR,
        summary:
          runnerDiffDollars > 0
            ? `Runner made +$${Math.round(runnerDiffDollars)} more`
            : `Protected $${Math.abs(Math.round(runnerDiffDollars))}`,
      },
    });
  }

  // Build scale-ins array
  const scaleIns: NonNullable<JournalEntry["execution"]>["scaleIns"] = [];
  if (wantScaleIn && addQty > 0) {
    const sMs = entryTimeMs + Math.round(timeInTradeMs * 0.24);
    scaleIns.push({
      scaleInNumber: 1,
      price: scaleInPrice,
      qty: addQty,
      tsMs: sMs,
      tsUtc: new Date(sMs).toISOString(),
      tsLocal: formatHHMM(entryMin + Math.round(holdMin * 0.24)),
      avgEntryAfter: averageEntry,
      marketPrice: scaleInPrice,
      unrealizedPointsAtAdd: scaleInDeltaPts,
      rAtTime: round2(scaleInDeltaPts / initialRiskPts),
      inProfitAtAdd: scaleInIsConviction,
      classification: scaleInIsConviction ? "CONVICTION" : "AVERAGING_RISK",
      classificationLabel: scaleInIsConviction ? "Conviction add" : "Averaging risk",
      slAtOrBeyondBeAtAdd: scaleInIsConviction,
      timeSinceEntryMs: sMs - entryTimeMs,
    });
  }

  const exitReasonExec: "SL" | "TP" | "MANUAL" =
    targetOutcome === "win"
      ? rMultiple >= plannedRR * 0.9 ? "TP" : "MANUAL"
      : targetOutcome === "loss"
        ? "SL"
        : "SL";

  const exitReasonEntry: JournalEntry["exitReason"] =
    exitReasonExec === "TP"
      ? "tp"
      : targetOutcome === "breakeven"
        ? "breakeven"
        : exitReasonExec === "SL"
          ? slModifications.some((m) => m.trailed) ? "trailed-sl" : "sl"
          : "manual";

  // Pre-trade checklist (disciplined trades confirm all 5; rule-broken trades skip 1-3)
  const preTradeChecklist: PreTradeChecklistItem[] = CHECKLIST_TEMPLATES.map((label, idx) => ({
    label,
    confirmed: isRuleBreak ? idx < 2 : !(idx === 2 && rand() < 0.08),
  }));

  // Psychology & Mistakes
  const widenedStop = slModifications.some((m) => m.widened);
  const chokedTrade = targetOutcome === "breakeven" && mfePoints > initialRiskPts * 1.3;
  const isRevenge = isRuleBreak && gapFromPreviousMs != null && gapFromPreviousMs < 5 * 60_000;
  const isFomo = isRuleBreak && !isRevenge && rand() < 0.55;
  const isFearExit = !isRuleBreak && targetOutcome === "win" && rMultiple < 0.9 && mfePoints > initialRiskPts * 1.5;

  const disciplineScore = isRuleBreak
    ? Math.round(42 + rand() * 20)
    : isFearExit || chokedTrade
      ? Math.round(68 + rand() * 14)
      : Math.round(86 + rand() * 12);

  const psychTags: string[] = [];
  if (widenedStop) psychTags.push("widened_sl");
  if (isFearPartial) psychTags.push("fear_partial");
  if (wantScaleIn && !scaleInIsConviction) psychTags.push("averaging_risk");
  if (chokedTrade) psychTags.push("choked_trade");
  if (!isRuleBreak && !isFearExit && !chokedTrade) psychTags.push("clean_execution");

  const emotionBefore = isRuleBreak
    ? isRevenge ? "Frustrated" : isFomo ? "FOMO" : "Anxious"
    : (["Calm", "Focused", "Confident"] as const)[Math.floor(rand() * 3)]!;

  const mistakeCategory = widenedStop
    ? "Moved stop"
    : isRevenge
      ? "Revenge trade"
      : isFomo
        ? "FOMO"
        : isFearExit
          ? "Exited early"
          : undefined;

  const macroContext = buildMacroContext(date, inst.symbol, entryMin, exitMin, rand);

  const entryTimeStr = formatHHMM(entryMin);
  const exitTimeStr = formatHHMM(exitMin);

  return {
    id,
    date,
    pnl: netPnl,
    rr: rMultiple,
    rMultiple,
    outcome: netPnl > 0 ? "win" : netPnl < 0 ? "loss" : "breakeven",
    instrument: inst.symbol,
    direction,
    setup: setup.name,
    setupId: setup.id,
    setupQuality: quality,
    challengeId,
    planId,
    planDate: date,
    gapFromPreviousMs,
    tradeIndexOfDay,
    tradeNumber: tradeIndexOfDay === 1 ? 1 : 2,
    entryTime: entryTimeStr,
    exitTime: exitTimeStr,
    entryPrice: averageEntry,
    exitPrice: finalExitPrice,
    stopLoss: currentSl,
    initialStopLoss: initialSl,
    takeProfit: finalTp,
    quantity: totalQuantity,
    size: totalQuantity,
    fees,
    maxProfit: mfeMoney,
    maxProfitPrice: mfePrice,
    maxProfitAt: entryTimeMs + Math.round(timeInTradeMs * 0.68),
    maxLoss: maeMoney,
    maxLossPrice: maePrice,
    maxLossAt: entryTimeMs + Math.round(timeInTradeMs * 0.25),
    exitReason: exitReasonEntry,
    holdMinutes: holdMin,
    holdDuration: formatHoldDuration(holdMin),
    holdTimeSource: "auto",
    ruleBroken: isRuleBreak || widenedStop,
    addedToPosition: wantScaleIn,
    tags: psychTags,
    notes: isRuleBreak
      ? `${setup.name} entered ${isRevenge ? "too quickly after prior loss" : "outside A+ confirmation"}; ${widenedStop ? "widened stop under heat." : "forced entry."}`
      : `${setup.name} on ${inst.symbol}: clean ${direction} execution inside NY Kill Zone.`,
    images: [],
    preTradeChecklist,
    reflection: {
      followedSetup: !isRuleBreak,
      followedRisk: !widenedStop && !(wantScaleIn && !scaleInIsConviction),
      wentWell: isRuleBreak ? "Logged full review immediately." : "Waited for liquidity sweep and clean displacement.",
      wentPoorly: isRuleBreak ? "Broke cooldown / stop discipline." : undefined,
      lesson: isRuleBreak ? "Respect 15m post-loss cooldown and never widen SL." : "Let runners reach external liquidity.",
      updatedAt: exitTimeMs + 300_000,
    },
    review: {
      execution: {
        planned: !isRuleBreak,
        correctTime: entryMin >= 9 * 60 + 33 && entryMin <= 11 * 60 + 15,
        followedStop: !widenedStop,
        movedStop: slModifications.length > 0,
        exitedEarly: isFearExit,
        chased: isFomo,
      },
      psychology: {
        emotionBefore,
        emotionAfter: netPnl > 0 ? "Calm" : isRuleBreak ? "Frustrated" : "Composed",
        fomo: isFomo,
        revenge: isRevenge,
        fearExit: isFearExit,
      },
      outcome: {
        followedPlan: !isRuleBreak,
        processVerdict: isRuleBreak ? "process-failure" : quality === "A+" ? "a-plus" : "process-success",
      },
      followUp: mistakeCategory
        ? {
            mistakeCategory,
            mistake: mistakeCategory,
            tags: [
              {
                key: mistakeCategory,
                primary: true,
                source: "you",
                voters: ["you", "rules"],
                support: 2,
                evidence: [{ src: "execution", role: "system", quote: mistakeCategory }],
                confirmed: true,
              },
            ],
          }
        : undefined,
      reviewedAt: exitTimeMs + 600_000,
    },
    macroContext,
    captureSource: {
      platform: "TradingView",
      rawSymbol: inst.rawSymbol,
      pointValue: pv,
      capturedAutomatically: true,
      timezone: "America/New_York",
      entryTimeMs,
      entryTimeUtc: new Date(entryTimeMs).toISOString(),
      entryTimeLocal: entryTimeStr,
      entryTimeNy: entryTimeStr,
      exitTimeMs,
      exitTimeUtc: new Date(exitTimeMs).toISOString(),
      exitTimeLocal: exitTimeStr,
      exitTimeNy: exitTimeStr,
    },
    execution: {
      entries: [
        {
          price: entryPrice,
          qty: initialQty,
          tsMs: entryTimeMs,
          tsUtc: new Date(entryTimeMs).toISOString(),
          tsLocal: entryTimeStr,
          isInitial: true,
        },
        ...(wantScaleIn
          ? [
              {
                price: scaleInPrice,
                qty: addQty,
                tsMs: entryTimeMs + Math.round(timeInTradeMs * 0.24),
                tsUtc: new Date(entryTimeMs + Math.round(timeInTradeMs * 0.24)).toISOString(),
                tsLocal: formatHHMM(entryMin + Math.round(holdMin * 0.24)),
                isInitial: false,
              },
            ]
          : []),
      ],
      initialEntryPrice: entryPrice,
      averageEntry,
      totalQuantity,
      finalExitPrice,
      exitReason: exitReasonExec,
      riskPlan: {
        initialSl,
        initialTp,
        finalSl: currentSl,
        finalTp,
        initialRiskPoints: initialRiskPts,
        initialRiskMoney,
        plannedRR,
      },
      slModifications,
      tpModifications,
      partials,
      partialsPnlTotal: round2(partials.reduce((s, p) => s + p.pnl, 0)),
      remainderQuantity: remainderQty,
      remainderPnl: round2(remainderGross - (fees - partialFees)),
      scaleIns,
      addedToPosition: wantScaleIn,
      addedToPositionLabel: wantScaleIn ? (scaleInIsConviction ? "Conviction add" : "Averaging risk") : null,
      timing: {
        timeInTradeMs,
        timeToFirstSlMoveMs: slModifications[0]?.timeSinceEntryMs ?? null,
        timeToFirstPartialMs: partials[0]?.timeSinceEntryMs ?? null,
        timeBetweenActionsMs: slModifications
          .map((m) => m.timeGapSincePrevMs)
          .filter((v): v is number => v != null),
        timeInProfitMs: Math.round(timeInTradeMs * (targetOutcome === "win" ? 0.72 : 0.28)),
        timeInDrawdownMs: Math.round(timeInTradeMs * (targetOutcome === "win" ? 0.24 : 0.68)),
        timeAtFlatMs: Math.round(timeInTradeMs * 0.04),
      },
      result: {
        grossPnl,
        fees,
        netPnl,
        rMultiple,
        mfe: { points: mfePoints, money: mfeMoney, price: mfePrice, tsMs: entryTimeMs + Math.round(timeInTradeMs * 0.68) },
        mae: { points: maePoints, money: maeMoney, price: maePrice, tsMs: entryTimeMs + Math.round(timeInTradeMs * 0.25) },
        plannedVsActualExit: {
          plannedTp: initialTp,
          plannedSl: initialSl,
          actualExit: finalExitPrice,
          exitReason: exitReasonExec,
          hitPlannedTp: exitReasonExec === "TP",
          hitPlannedSl: exitReasonExec === "SL" && targetOutcome === "loss",
          diffFromPlannedTpPoints: round2((initialTp - finalExitPrice) * dirSign),
          diffFromPlannedSlPoints: round2((finalExitPrice - initialSl) * dirSign),
          capturedPlannedMovePct:
            initialRiskPts * plannedRR > 0
              ? Math.round((realizedPtsFromAvg / (initialRiskPts * plannedRR)) * 100)
              : null,
        },
      },
    },
    psychology: {
      verdict: isRuleBreak ? "Discipline leak" : isFearExit ? "Early exit" : "Clean execution",
      disciplineScore,
      factors: [
        {
          label: isRuleBreak ? "Rule adherence" : "Setup confirmation",
          delta: isRuleBreak ? -28 : 14,
          detail: isRuleBreak ? "Entered outside plan or widened stop." : "Confirmed sweep + Kill Zone timing.",
        },
      ],
      tags: psychTags,
      reasons: mistakeCategory ? [mistakeCategory] : ["Followed plan"],
      primaryReason: mistakeCategory ?? "Followed plan",
      chokedTrade,
      narrative: isRuleBreak
        ? "Execution drifted from pre-trade rules under pressure."
        : "Managed risk cleanly with structured stop progression.",
    },
    brokerSource: "tradingview",
    schemaVersion: 3,
    createdAt: exitTimeMs,
    updatedAt: exitTimeMs,
  };
}

/* ------------------------------------------------------------------ */
/*  Main Generator: Full Mathematically Consistent Analytics Bundle   */
/* ------------------------------------------------------------------ */

export function generateDemoAnalyticsBundle(): DemoAnalyticsBundle {
  const rand = mulberry32(20260419);

  // Collect last ~76 weekday trading dates ending yesterday (approx. 3.5–4 months)
  const tradingDates: string[] = [];
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - 1);
  while (tradingDates.length < 76) {
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) {
      tradingDates.push(toIsoDate(cursor));
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  tradingDates.reverse(); // chronological oldest -> newest

  const firstDate = tradingDates[0]!;
  const midDate1 = tradingDates[18]!;
  const midDate2 = tradingDates[36]!;
  const midDate3 = tradingDates[50]!;
  const recentDate = tradingDates[58]!;

  // 6 Realistic Prop Accounts across 4 Real Firms (Active Eval, 2 Funded, 1 Passed, 2 Failed)
  const challenges: Challenge[] = [
    {
      id: "demo-ch-tradeify-eval",
      name: "Tradeify 50K Growth #3",
      firmId: "tradeify",
      firmName: "Tradeify",
      planName: "50K Growth",
      accountKind: "evaluation",
      accountStatus: "active",
      startingBalance: 50000,
      targetBalance: 53000,
      maxDrawdown: 2000,
      drawdownMode: "dynamic",
      trailingBasis: "eod",
      dailyLossLimit: 1250,
      dailyLossMode: "soft",
      startDate: recentDate,
      createdAt: nyDateTimeMs(recentDate, 8 * 60),
    },
    {
      id: "demo-ch-topstep-xfa",
      name: "Topstep 50K XFA #1",
      firmId: "topstep",
      firmName: "Topstep",
      planName: "50K XFA",
      accountKind: "funded",
      accountStatus: "active",
      startingBalance: 50000,
      maxDrawdown: 2000,
      drawdownMode: "dynamic",
      trailingBasis: "eod",
      lockLevelDelta: 0,
      payoutLocksFloor: true,
      dailyLossLimit: 1000,
      dailyLossMode: "soft",
      minDayProfit: 150,
      profitSplitPct: 90,
      startDate: midDate1,
      createdAt: nyDateTimeMs(midDate1, 8 * 60),
    },
    {
      id: "demo-ch-tradeify-funded",
      name: "Tradeify 50K Funded #2",
      firmId: "tradeify",
      firmName: "Tradeify",
      planName: "50K Straight",
      accountKind: "funded",
      accountStatus: "active",
      startingBalance: 50000,
      maxDrawdown: 2000,
      drawdownMode: "dynamic",
      trailingBasis: "eod",
      lockLevelDelta: 100,
      payoutLocksFloor: true,
      dailyLossLimit: 1250,
      dailyLossMode: "soft",
      profitSplitPct: 90,
      startDate: midDate2,
      createdAt: nyDateTimeMs(midDate2, 8 * 60),
    },
    {
      id: "demo-ch-lucid-passed",
      name: "Lucid 50K Eval #1",
      firmId: "lucid",
      firmName: "Lucid Trading",
      planName: "50K Pro",
      accountKind: "evaluation",
      accountStatus: "passed",
      startingBalance: 50000,
      targetBalance: 53000,
      maxDrawdown: 2000,
      drawdownMode: "dynamic",
      trailingBasis: "eod",
      dailyLossLimit: 1000,
      startDate: firstDate,
      endDate: midDate1,
      createdAt: nyDateTimeMs(firstDate, 8 * 60),
    },
    {
      id: "demo-ch-topstep-fail-dd",
      name: "Topstep 50K Combine #2",
      firmId: "topstep",
      firmName: "Topstep",
      planName: "50K Combine",
      accountKind: "evaluation",
      accountStatus: "failed",
      startingBalance: 50000,
      targetBalance: 53000,
      maxDrawdown: 2000,
      drawdownMode: "dynamic",
      trailingBasis: "eod",
      dailyLossLimit: 1000,
      startDate: midDate2,
      endDate: midDate3,
      createdAt: nyDateTimeMs(midDate2, 8 * 60),
    },
    {
      id: "demo-ch-fundednext-fail-dll",
      name: "FundedNext 25K Rapid #1",
      firmId: "fundednext",
      firmName: "FundedNext",
      planName: "25K Rapid",
      accountKind: "evaluation",
      accountStatus: "failed",
      startingBalance: 25000,
      targetBalance: 26500,
      maxDrawdown: 1250,
      drawdownMode: "static",
      dailyLossLimit: 600,
      dailyLossMode: "hard",
      startDate: midDate3,
      endDate: recentDate,
      createdAt: nyDateTimeMs(midDate3, 8 * 60),
    },
  ];

  const entries: JournalEntry[] = [];
  const plans: TradePlan[] = [];
  const dailyPlans: Record<string, TradePlan> = {};
  const dayLogs: NoTradeLog[] = [];
  const manualRuleChecks: Record<string, Record<string, boolean>> = {};

  let tradeCounter = 1;

  for (let dayIdx = 0; dayIdx < tradingDates.length; dayIdx++) {
    const date = tradingDates[dayIdx]!;

    // Reserve ~14% of days as disciplined No-Trade days (choppy / FOMC wait)
    if (dayIdx % 9 === 4 && dayIdx > 5 && dayIdx < tradingDates.length - 3) {
      dayLogs.push({
        date,
        reason: "Choppy pre-FOMC range — respected no-trade plan.",
        createdAt: nyDateTimeMs(date, 11 * 60 + 30),
      });
      manualRuleChecks[date] = {
        "demo-rule-prep": true,
        "demo-rule-cooldown": true,
        "demo-rule-review": true,
      };
      continue;
    }

    // Assign each day to a realistic prop account based on timeline phase
    let challengeId: string;
    let isFailedDdDay = false;
    let isFailedDllDay = false;

    if (dayIdx < 16) {
      challengeId = "demo-ch-lucid-passed";
    } else if (dayIdx >= 16 && dayIdx < 34) {
      challengeId = "demo-ch-topstep-xfa";
    } else if (dayIdx >= 34 && dayIdx < 39) {
      // 5-day drawdown slide that breaches Topstep Combine #2 (> $2,000 loss)
      challengeId = "demo-ch-topstep-fail-dd";
      isFailedDdDay = true;
    } else if (dayIdx >= 39 && dayIdx < 50) {
      challengeId = "demo-ch-tradeify-funded";
    } else if (dayIdx === 51) {
      // Single-day hard DLL breach (> $600 daily loss) on FundedNext 25K
      challengeId = "demo-ch-fundednext-fail-dll";
      isFailedDllDay = true;
    } else if (dayIdx >= 52 && dayIdx < 58) {
      challengeId = "demo-ch-topstep-xfa";
    } else {
      challengeId = "demo-ch-tradeify-eval";
    }

    const isDisciplinedDay = !isFailedDdDay && !isFailedDllDay && rand() < 0.78;
    const daySetup = DEMO_PLAYBOOK[Math.floor(rand() * DEMO_PLAYBOOK.length)]!;
    const dayQuality: SetupQuality = isDisciplinedDay
      ? rand() < 0.42 ? "A+" : "A"
      : rand() < 0.55 ? "B" : "C";

    const plan = buildDemoPlan(date, challengeId, daySetup, dayQuality, rand, isDisciplinedDay);
    plans.push(plan);
    dailyPlans[date] = plan;

    manualRuleChecks[date] = {
      "demo-rule-prep": isDisciplinedDay || rand() < 0.6,
      "demo-rule-cooldown": isDisciplinedDay,
      "demo-rule-review": isDisciplinedDay || rand() < 0.75,
    };

    // Trades per day: 1 to 4 (occasionally 5 on undisciplined days)
    const tradesToday = isFailedDllDay
      ? 2
      : isFailedDdDay
        ? 2
        : isDisciplinedDay
          ? rand() < 0.48 ? 1 : rand() < 0.85 ? 2 : 3
          : rand() < 0.45 ? 3 : rand() < 0.8 ? 4 : 5;

    let cursorMin = 9 * 60 + 34 + Math.floor(rand() * 14); // 09:34 - 09:48 NY
    let prevExitMs: number | null = null;
    let prevWasLoss = false;

    for (let t = 1; t <= tradesToday; t++) {
      const setup = t === 1 ? daySetup : DEMO_PLAYBOOK[Math.floor(rand() * DEMO_PLAYBOOK.length)]!;
      // Pick instrument (weighted toward MNQ/MES, with NQ/ES/MGC variety)
      const instRoll = rand();
      const inst =
        isFailedDllDay
          ? INSTRUMENTS[0]! // MNQ
          : instRoll < 0.42
            ? INSTRUMENTS[0]! // MNQ
            : instRoll < 0.68
              ? INSTRUMENTS[1]! // MES
              : instRoll < 0.80
                ? INSTRUMENTS[2]! // NQ
                : instRoll < 0.90
                  ? INSTRUMENTS[3]! // ES
                  : INSTRUMENTS[4]!; // MGC

      // Gap between trades: disciplined waits 15-65m; undisciplined after loss jumps in 2-8m
      let gapMin = 0;
      if (t > 1) {
        if (!isDisciplinedDay && prevWasLoss && rand() < 0.7) {
          gapMin = 2 + Math.floor(rand() * 4); // < 5m revenge bucket
        } else if (rand() < 0.32) {
          gapMin = 6 + Math.floor(rand() * 8); // 5-15m bucket
        } else if (rand() < 0.78) {
          gapMin = 18 + Math.floor(rand() * 35); // 15-60m bucket
        } else {
          gapMin = 65 + Math.floor(rand() * 40); // 1h+ bucket
        }
        cursorMin += gapMin;
      }

      const entryMin = Math.min(cursorMin, 15 * 60 + 10);
      const entryTimeMs = nyDateTimeMs(date, entryMin);
      const gapFromPreviousMs = prevExitMs != null ? Math.max(60_000, entryTimeMs - prevExitMs) : null;

      // Hold duration varies from 4m scalps to 75m runners
      const holdMin =
        rand() < 0.25
          ? 5 + Math.floor(rand() * 9)
          : rand() < 0.72
            ? 15 + Math.floor(rand() * 26)
            : 42 + Math.floor(rand() * 38);

      // Determine quality & rule-break
      const isLateOvertrade = t >= 4;
      const isRuleBreak = isFailedDdDay || isFailedDllDay || isLateOvertrade || (!isDisciplinedDay && rand() < 0.62);
      const quality: SetupQuality = isRuleBreak
        ? rand() < 0.5 ? "C" : "B"
        : t === 1 && rand() < 0.52 ? "A+" : t <= 2 ? "A" : "B";

      // Varying contract sizes (1, 2, 3, 4, 5) for Size Scaling chart
      const quantity =
        inst.symbol === "NQ" || inst.symbol === "ES"
          ? rand() < 0.7 ? 1 : 2
          : isFailedDllDay
            ? 4
            : [1, 2, 2, 3, 4, 5][Math.floor(rand() * 6)]!;

      // Outcome probabilities calibrated so edge is clear and prop accounts match exact statuses
      let targetOutcome: "win" | "loss" | "breakeven";
      let forceApproxR: number | undefined;

      if (isFailedDllDay) {
        // 2 losing trades totaling ~-$700 on FundedNext 25K (breaches $600 DLL!)
        targetOutcome = "loss";
        forceApproxR = -1.75;
      } else if (isFailedDdDay) {
        // Losing streak totaling ~-$2,300 on Topstep Combine #2 (breaches $2,000 EOD DD!)
        targetOutcome = rand() < 0.85 ? "loss" : "breakeven";
        forceApproxR = targetOutcome === "loss" ? -1.45 : 0;
      } else if (isRuleBreak) {
        targetOutcome = rand() < 0.24 ? "win" : rand() < 0.90 ? "loss" : "breakeven";
      } else {
        const winProb = quality === "A+" ? 0.68 : quality === "A" ? 0.58 : 0.44;
        const r = rand();
        targetOutcome = r < winProb ? "win" : r < winProb + 0.08 ? "breakeven" : "loss";
      }

      const direction: TradeDirection =
        plan.bias === "long"
          ? rand() < 0.8 ? "long" : "short"
          : rand() < 0.8 ? "short" : "long";

      const entry = buildExactTrade({
        id: `demo-tr-${String(tradeCounter++).padStart(3, "0")}`,
        date,
        challengeId,
        planId: plan.id,
        setup,
        inst,
        direction,
        entryMin,
        holdMin,
        gapFromPreviousMs,
        tradeIndexOfDay: t,
        quality,
        quantity,
        targetOutcome,
        isRuleBreak,
        forceApproxR,
        rand,
      });

      entries.push(entry);
      prevExitMs = nyDateTimeMs(date, entryMin + holdMin);
      prevWasLoss = entry.pnl < 0;
      cursorMin = entryMin + holdMin;
    }
  }

  // Fee & Payout Ledger — mathematically aligned with the 6 prop accounts
  const feeLedger: FeeLedgerEntry[] = [
    {
      id: "demo-fee-1",
      kind: "eval_fee",
      amount: 149,
      date: firstDate,
      challengeId: "demo-ch-lucid-passed",
      firmName: "Lucid Trading",
      note: "50K Pro evaluation fee",
      autoSource: "manual",
      createdAt: nyDateTimeMs(firstDate, 8 * 60),
      updatedAt: nyDateTimeMs(firstDate, 8 * 60),
    },
    {
      id: "demo-fee-2",
      kind: "eval_fee",
      amount: 49,
      date: midDate1,
      challengeId: "demo-ch-topstep-xfa",
      firmName: "Topstep",
      note: "50K Combine subscription",
      autoSource: "manual",
      createdAt: nyDateTimeMs(midDate1, 8 * 60),
      updatedAt: nyDateTimeMs(midDate1, 8 * 60),
    },
    {
      id: "demo-fee-3",
      kind: "activation",
      amount: 149,
      date: midDate1,
      challengeId: "demo-ch-topstep-xfa",
      firmName: "Topstep",
      note: "XFA activation fee",
      autoSource: "manual",
      createdAt: nyDateTimeMs(midDate1, 9 * 60),
      updatedAt: nyDateTimeMs(midDate1, 9 * 60),
    },
    {
      id: "demo-fee-4",
      kind: "eval_fee",
      amount: 49,
      date: midDate2,
      challengeId: "demo-ch-topstep-fail-dd",
      firmName: "Topstep",
      note: "50K Combine #2",
      autoSource: "manual",
      createdAt: nyDateTimeMs(midDate2, 8 * 60),
      updatedAt: nyDateTimeMs(midDate2, 8 * 60),
    },
    {
      id: "demo-fee-5",
      kind: "reset",
      amount: 49,
      date: tradingDates[37]!,
      challengeId: "demo-ch-topstep-fail-dd",
      firmName: "Topstep",
      note: "Combine reset",
      autoSource: "manual",
      createdAt: nyDateTimeMs(tradingDates[37]!, 16 * 60),
      updatedAt: nyDateTimeMs(tradingDates[37]!, 16 * 60),
    },
    {
      id: "demo-fee-6",
      kind: "eval_fee",
      amount: 509,
      date: midDate2,
      challengeId: "demo-ch-tradeify-funded",
      firmName: "Tradeify",
      note: "50K Straight to Sim Funded",
      autoSource: "manual",
      createdAt: nyDateTimeMs(midDate2, 8 * 60),
      updatedAt: nyDateTimeMs(midDate2, 8 * 60),
    },
    {
      id: "demo-fee-7",
      kind: "eval_fee",
      amount: 119,
      date: midDate3,
      challengeId: "demo-ch-fundednext-fail-dll",
      firmName: "FundedNext",
      note: "25K Rapid evaluation",
      autoSource: "manual",
      createdAt: nyDateTimeMs(midDate3, 8 * 60),
      updatedAt: nyDateTimeMs(midDate3, 8 * 60),
    },
    {
      id: "demo-fee-8",
      kind: "eval_fee",
      amount: 139,
      date: recentDate,
      challengeId: "demo-ch-tradeify-eval",
      firmName: "Tradeify",
      note: "50K Growth evaluation",
      autoSource: "manual",
      createdAt: nyDateTimeMs(recentDate, 8 * 60),
      updatedAt: nyDateTimeMs(recentDate, 8 * 60),
    },
    {
      id: "demo-fee-9",
      kind: "subscription",
      amount: 139,
      date: tradingDates[68]!,
      challengeId: "demo-ch-tradeify-eval",
      firmName: "Tradeify",
      note: "Monthly renewal",
      autoSource: "renewal",
      createdAt: nyDateTimeMs(tradingDates[68]!, 8 * 60),
      updatedAt: nyDateTimeMs(tradingDates[68]!, 8 * 60),
    },
    // Payouts received
    {
      id: "demo-payout-1",
      kind: "payout",
      amount: 1850,
      date: tradingDates[29]!,
      challengeId: "demo-ch-topstep-xfa",
      firmName: "Topstep",
      note: "XFA Payout #1",
      autoSource: "manual",
      createdAt: nyDateTimeMs(tradingDates[29]!, 16 * 60),
      updatedAt: nyDateTimeMs(tradingDates[29]!, 16 * 60),
    },
    {
      id: "demo-payout-2",
      kind: "payout",
      amount: 2400,
      date: tradingDates[49]!,
      challengeId: "demo-ch-tradeify-funded",
      firmName: "Tradeify",
      note: "Tradeify Funded Payout #1",
      autoSource: "manual",
      createdAt: nyDateTimeMs(tradingDates[49]!, 16 * 60),
      updatedAt: nyDateTimeMs(tradingDates[49]!, 16 * 60),
    },
    {
      id: "demo-payout-3",
      kind: "payout",
      amount: 2150,
      date: tradingDates[62]!,
      challengeId: "demo-ch-topstep-xfa",
      firmName: "Topstep",
      note: "XFA Payout #2",
      autoSource: "manual",
      createdAt: nyDateTimeMs(tradingDates[62]!, 16 * 60),
      updatedAt: nyDateTimeMs(tradingDates[62]!, 16 * 60),
    },
  ];

  const disciplineRules: DisciplineRulesConfig = {
    tradingDays: [1, 2, 3, 4, 5],
    tradingHours: { enabled: true, start: "09:30", end: "11:30" },
    startMyDayCutoff: { enabled: true, time: "09:20" },
    requirePlaybook: true,
    requireStopLoss: true,
    maxLossPerTrade: { enabled: true, mode: "usd", value: 450 },
    maxLossPerDayAllAccounts: { enabled: true, value: 900 },
    manualRules: [
      { id: "demo-rule-prep", label: "Mark HTF liquidity & Daily Bias before 9:20 AM", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "demo-rule-cooldown", label: "Wait 15 minutes after any stop-out", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "demo-rule-review", label: "Complete post-session trade review", days: [1, 2, 3, 4, 5], enabled: true },
    ],
    manualRuleChecks,
  };

  const replaySessions: BacktestSessionSummary[] = [
    {
      id: "demo-bt-1",
      sessionName: "NY Open Sweep · MNQ Q4 Drill",
      strategyId: DEMO_PLAYBOOK[0]!.id,
      strategyName: DEMO_PLAYBOOK[0]!.name,
      firmId: "tradeify",
      firmName: "Tradeify",
      planName: "50K Growth",
      sizeLabel: "$50K",
      challengeOutcome: "passed",
      instruments: ["MNQ"],
      dateRange: { start: tradingDates[10]!, end: tradingDates[28]! },
      sessionWindow: { startTime: "09:30", endTime: "11:00", timeZone: "America/New_York" },
      windowLabel: "NY Kill Zone",
      startingBalance: 50000,
      endingBalance: 53420,
      netPnl: 3420,
      winRate: 62,
      totalTrades: 21,
      profitFactor: 2.34,
      maxDrawdown: 680,
      maxDailyLoss: 420,
      accountType: "prop",
      status: "passed",
      stage: "funded",
      payoutCount: 1,
      totalWithdrawnNet: 1800,
      timeframe: "1m",
      lastModified: nyDateTimeMs(tradingDates[65]!, 18 * 60),
      createdAt: nyDateTimeMs(tradingDates[60]!, 18 * 60),
    },
    {
      id: "demo-bt-2",
      sessionName: "1M SMT + IFVG · ES/NQ Pair",
      strategyId: DEMO_PLAYBOOK[1]!.id,
      strategyName: DEMO_PLAYBOOK[1]!.name,
      firmId: "topstep",
      firmName: "Topstep",
      planName: "50K Combine",
      sizeLabel: "$50K",
      challengeOutcome: "passed",
      instruments: ["MNQ", "MES"],
      dateRange: { start: tradingDates[30]!, end: tradingDates[48]! },
      sessionWindow: { startTime: "09:30", endTime: "11:00", timeZone: "America/New_York" },
      windowLabel: "NY Kill Zone",
      startingBalance: 50000,
      endingBalance: 53180,
      netPnl: 3180,
      winRate: 58,
      totalTrades: 19,
      profitFactor: 2.05,
      maxDrawdown: 840,
      maxDailyLoss: 510,
      accountType: "prop",
      status: "passed",
      stage: "evaluation",
      timeframe: "1m",
      lastModified: nyDateTimeMs(tradingDates[70]!, 19 * 60),
      createdAt: nyDateTimeMs(tradingDates[66]!, 19 * 60),
    },
    {
      id: "demo-bt-3",
      sessionName: "London Breaker · MGC Volatility",
      strategyId: DEMO_PLAYBOOK[2]!.id,
      strategyName: DEMO_PLAYBOOK[2]!.name,
      firmId: "fundednext",
      firmName: "FundedNext",
      planName: "25K Rapid",
      sizeLabel: "$25K",
      failureReason: "Daily loss limit breached",
      challengeOutcome: "failed",
      instruments: ["MGC"],
      dateRange: { start: tradingDates[45]!, end: tradingDates[55]! },
      sessionWindow: { startTime: "08:30", endTime: "10:30", timeZone: "America/New_York" },
      windowLabel: "Premarket + Open",
      startingBalance: 25000,
      endingBalance: 24210,
      netPnl: -790,
      winRate: 38,
      totalTrades: 13,
      profitFactor: 0.72,
      maxDrawdown: 940,
      maxDailyLoss: 640,
      accountType: "prop",
      status: "failed",
      stage: "evaluation",
      timeframe: "5m",
      lastModified: nyDateTimeMs(tradingDates[72]!, 17 * 60),
      createdAt: nyDateTimeMs(tradingDates[71]!, 17 * 60),
    },
  ];

  return {
    entries,
    plans,
    dailyPlans,
    dayLogs,
    challenges,
    activeChallenge: challenges[0]!,
    feeLedger,
    playbook: DEMO_PLAYBOOK,
    disciplineRules,
    replaySessions,
    startingEquity: 50000,
    targetEquity: 53000,
    maxDrawdown: 2000,
  };
}

/** Backward-compatible entry generator returning the full mathematically populated demo trades. */
export function generateDemoEntries(): JournalEntry[] {
  return generateDemoAnalyticsBundle().entries;
}

export type DemoScenario = "1" | "2";

/**
 * Second read-only demo dataset ("Apex 50K · Drawdown Stress", ~84 trades):
 * Engineered to exercise drawdown pressure, Adams & MacKay edge decay,
 * post-exit breakeven winner-cutting, tight stop-outs running to TP,
 * 4th-trade overtrading, and a negative-expectancy setup cell.
 */
export function generateStressDemoAnalyticsBundle(): DemoAnalyticsBundle {
  const rand = mulberry32(20261225);

  const tradingDates: string[] = [];
  const cursor = new Date();
  cursor.setDate(cursor.getDate() - 1);
  while (tradingDates.length < 44) {
    const dow = cursor.getDay();
    if (dow !== 0 && dow !== 6) {
      tradingDates.push(toIsoDate(cursor));
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  tradingDates.reverse();

  const firstDate = tradingDates[0]!;
  const challenge: Challenge = {
    id: "demo-ch-apex-stress",
    name: "Apex 50K Funded #2",
    firmId: "apex",
    firmName: "Apex Trader Funding",
    planName: "50K PA",
    accountKind: "funded",
    accountStatus: "active",
    startingBalance: 50000,
    targetBalance: 53000,
    maxDrawdown: 2000,
    drawdownMode: "dynamic",
    trailingBasis: "eod",
    dailyLossLimit: 1000,
    dailyLossMode: "soft",
    profitSplitPct: 90,
    startDate: firstDate,
    createdAt: nyDateTimeMs(firstDate, 8 * 60),
  };

  const entries: JournalEntry[] = [];
  const plans: TradePlan[] = [];
  const dailyPlans: Record<string, TradePlan> = {};
  const dayLogs: NoTradeLog[] = [];
  const manualRuleChecks: Record<string, Record<string, boolean>> = {};

  let tradeCounter = 1;
  let bePostExitCount = 0;
  let stopOutPostExitCount = 0;

  for (let dayIdx = 0; dayIdx < tradingDates.length; dayIdx++) {
    const date = tradingDates[dayIdx]!;
    const inDecayPhase = dayIdx >= 28;
    const isOvertradeDay = inDecayPhase && dayIdx % 3 === 0;
    const tradesToday = isOvertradeDay ? 4 : dayIdx % 4 === 0 ? 1 : 2;

    const daySetup = inDecayPhase && dayIdx % 2 === 0
      ? DEMO_PLAYBOOK[3]!
      : DEMO_PLAYBOOK[dayIdx % 3]!;
    const dayQuality: SetupQuality = inDecayPhase ? "B" : dayIdx % 2 === 0 ? "A+" : "A";
    const plan = buildDemoPlan(date, challenge.id, daySetup, dayQuality, rand, !inDecayPhase);
    plans.push(plan);
    dailyPlans[date] = plan;

    manualRuleChecks[date] = {
      "demo-rule-prep": !inDecayPhase || dayIdx % 2 === 0,
      "demo-rule-cooldown": !inDecayPhase,
      "demo-rule-review": !inDecayPhase || dayIdx % 3 === 0,
    };

    let cursorMin = 9 * 60 + 35 + Math.floor(rand() * 12);
    let prevExitMs: number | null = null;

    for (let t = 1; t <= tradesToday; t++) {
      const isFourthTrade = t >= 4;
      const setup = isFourthTrade
        ? DEMO_PLAYBOOK[3]!
        : t === 1
          ? daySetup
          : DEMO_PLAYBOOK[(dayIdx + t) % DEMO_PLAYBOOK.length]!;
      const inst = t % 2 === 1 ? INSTRUMENTS[0]! : INSTRUMENTS[1]!;

      if (t > 1) {
        cursorMin += isFourthTrade ? 18 : 22 + Math.floor(rand() * 20);
      }
      const entryMin = Math.min(cursorMin, 14 * 60 + 45);
      const entryTimeMs = nyDateTimeMs(date, entryMin);
      const gapFromPreviousMs = prevExitMs != null ? Math.max(60_000, entryTimeMs - prevExitMs) : null;
      const holdMin = 12 + Math.floor(rand() * 22);

      const isWeakSetup = setup.id === "demo-pb-sb";
      let targetOutcome: "win" | "loss" | "breakeven";
      let forceApproxR: number | undefined;

      if (isFourthTrade) {
        targetOutcome = "loss";
        forceApproxR = -1.05;
      } else if (isWeakSetup && inDecayPhase) {
        targetOutcome = rand() < 0.18 ? "win" : "loss";
        forceApproxR = targetOutcome === "win" ? 1.2 : -1.0;
      } else if (inDecayPhase) {
        const roll = rand();
        if (roll < 0.24) {
          targetOutcome = "win";
          forceApproxR = 1.15;
        } else if (roll < 0.44) {
          targetOutcome = "breakeven";
          forceApproxR = 0;
        } else {
          targetOutcome = "loss";
          forceApproxR = -0.92;
        }
      } else {
        const roll = rand();
        if (roll < 0.58) {
          targetOutcome = "win";
          forceApproxR = 1.85 + rand() * 0.5;
        } else if (roll < 0.72) {
          targetOutcome = "breakeven";
          forceApproxR = 0;
        } else {
          targetOutcome = "loss";
          forceApproxR = -0.88;
        }
      }

      const quantity = inst.symbol === "MNQ" ? 2 : 1;
      const direction: TradeDirection = isWeakSetup ? "long" : dayIdx % 2 === 0 ? "long" : "short";
      const entry = buildExactTrade({
        id: `stress-tr-${String(tradeCounter++).padStart(3, "0")}`,
        date,
        challengeId: challenge.id,
        planId: plan.id,
        setup,
        inst,
        direction,
        entryMin,
        holdMin,
        gapFromPreviousMs,
        tradeIndexOfDay: t,
        quality: isFourthTrade || isWeakSetup ? "C" : dayQuality,
        quantity,
        targetOutcome,
        isRuleBreak: isFourthTrade,
        forceApproxR,
        rand,
      });

      // Attach realistic post-exit tracking to breakeven exits (cutting winners early)
      if (targetOutcome === "breakeven" && bePostExitCount < 12) {
        const cutWinner = bePostExitCount < 9;
        const exitMs = entry.captureSource?.exitTimeMs ?? entryTimeMs + holdMin * 60_000;
        const winWindow = {
          status: "complete" as const,
          firstHit: (cutWinner ? "original_tp" : "original_sl") as "original_tp" | "original_sl",
          hitPrice: cutWinner ? entry.takeProfit ?? null : entry.initialStopLoss ?? null,
          hitAtMs: exitMs + 18 * 60_000,
          timeToOutcomeMs: 18 * 60_000,
          wentOnToTp: cutWinner,
          maxPastStopPoints: 0,
          maxPastStopR: 0,
          survivingStopSizeR: null,
          breakevenVerdict: (cutWinner ? "cut_winner" : "saved_loss") as "cut_winner" | "saved_loss",
          breakevenDeltaR: cutWinner ? -2.0 : 1.0,
          maxFavorableAfterExitPoints: cutWinner ? 40 : 4,
          maxFavorableAfterExitR: cutWinner ? 2.1 : 0.2,
          worstPullbackBeforePeakPoints: 6,
          worstPullbackBeforePeakR: 0.3,
          endClosePrice: entry.exitPrice ?? null,
          endCloseR: cutWinner ? 2.0 : -1.0,
          untouchedResultR: cutWinner ? 2.0 : -1.0,
          finestResolution: "1m",
        };
        entry.postExitTracking = {
          status: "complete",
          sameDayStatus: "complete",
          nextDayStatus: "complete",
          startedAtMs: exitMs,
          updatedAtMs: exitMs + 30 * 60_000,
          exitType: "breakeven",
          originalSl: entry.initialStopLoss ?? null,
          originalTp: entry.takeProfit ?? null,
          main: {
            legId: `${entry.id}-main`,
            exitType: "breakeven",
            isPartial: false,
            partialIndex: null,
            qty: quantity,
            exitPrice: entry.exitPrice ?? entry.entryPrice ?? 0,
            exitR: 0,
            exitTimeMs: exitMs,
            originalSl: entry.initialStopLoss ?? null,
            originalTp: entry.takeProfit ?? null,
            sameDay: winWindow,
            nextDay: winWindow,
          },
          partials: [],
          firstHit: winWindow.firstHit,
          timeToOutcomeMs: winWindow.timeToOutcomeMs,
          untouchedResultR: winWindow.untouchedResultR,
        };
        bePostExitCount++;
      } else if (targetOutcome === "loss" && !isFourthTrade && stopOutPostExitCount < 9) {
        const ranToTp = stopOutPostExitCount < 6;
        const exitMs = entry.captureSource?.exitTimeMs ?? entryTimeMs + holdMin * 60_000;
        const extraR = 0.24 + (stopOutPostExitCount % 4) * 0.06;
        const stopWindow = {
          status: "complete" as const,
          firstHit: (ranToTp ? "original_tp" : "original_sl") as "original_tp" | "original_sl",
          hitPrice: ranToTp ? entry.takeProfit ?? null : entry.initialStopLoss ?? null,
          hitAtMs: exitMs + 24 * 60_000,
          timeToOutcomeMs: 24 * 60_000,
          wentOnToTp: ranToTp,
          maxPastStopPoints: round2((entry.execution?.riskPlan.initialRiskPoints ?? 10) * extraR),
          maxPastStopR: round2(extraR),
          survivingStopSizeR: round2(1 + extraR),
          breakevenVerdict: null,
          breakevenDeltaR: null,
          maxFavorableAfterExitPoints: ranToTp ? 42 : 5,
          maxFavorableAfterExitR: ranToTp ? 2.1 : 0.2,
          worstPullbackBeforePeakPoints: round2((entry.execution?.riskPlan.initialRiskPoints ?? 10) * extraR),
          worstPullbackBeforePeakR: round2(extraR),
          endClosePrice: entry.exitPrice ?? null,
          endCloseR: ranToTp ? 2.0 : -1.0,
          untouchedResultR: -1.0,
          finestResolution: "1m",
        };
        entry.postExitTracking = {
          status: "complete",
          sameDayStatus: "complete",
          nextDayStatus: "complete",
          startedAtMs: exitMs,
          updatedAtMs: exitMs + 30 * 60_000,
          exitType: "original_sl",
          originalSl: entry.initialStopLoss ?? null,
          originalTp: entry.takeProfit ?? null,
          main: {
            legId: `${entry.id}-main`,
            exitType: "original_sl",
            isPartial: false,
            partialIndex: null,
            qty: quantity,
            exitPrice: entry.exitPrice ?? entry.entryPrice ?? 0,
            exitR: -1,
            exitTimeMs: exitMs,
            originalSl: entry.initialStopLoss ?? null,
            originalTp: entry.takeProfit ?? null,
            sameDay: stopWindow,
            nextDay: stopWindow,
          },
          partials: [],
          firstHit: stopWindow.firstHit,
          timeToOutcomeMs: stopWindow.timeToOutcomeMs,
          untouchedResultR: -1,
        };
        stopOutPostExitCount++;
      }

      entries.push(entry);
      prevExitMs = nyDateTimeMs(date, entryMin + holdMin);
      cursorMin = entryMin + holdMin;
    }
  }

  const disciplineRules: DisciplineRulesConfig = {
    tradingDays: [1, 2, 3, 4, 5],
    tradingHours: { enabled: true, start: "09:30", end: "11:30" },
    startMyDayCutoff: { enabled: true, time: "09:20" },
    requirePlaybook: true,
    requireStopLoss: true,
    maxLossPerTrade: { enabled: true, mode: "usd", value: 350 },
    maxLossPerDayAllAccounts: { enabled: true, value: 750 },
    manualRules: [
      { id: "demo-rule-prep", label: "Mark HTF liquidity & Daily Bias before 9:20 AM", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "demo-rule-cooldown", label: "Wait 15 minutes after any stop-out", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "demo-rule-review", label: "Complete post-session trade review", days: [1, 2, 3, 4, 5], enabled: true },
    ],
    manualRuleChecks,
  };

  return {
    entries,
    plans,
    dailyPlans,
    dayLogs,
    challenges: [challenge],
    activeChallenge: challenge,
    feeLedger: [
      {
        id: "stress-fee-1",
        kind: "activation",
        amount: 140,
        date: firstDate,
        challengeId: challenge.id,
        firmName: "Apex Trader Funding",
        note: "50K PA activation",
        autoSource: "manual",
        createdAt: nyDateTimeMs(firstDate, 8 * 60),
        updatedAt: nyDateTimeMs(firstDate, 8 * 60),
      },
    ],
    playbook: DEMO_PLAYBOOK,
    disciplineRules,
    replaySessions: [],
    startingEquity: 50000,
    targetEquity: 53000,
    maxDrawdown: 2000,
  };
}

export function generateDemoBundleByScenario(scenario: DemoScenario): DemoAnalyticsBundle {
  return scenario === "2" ? generateStressDemoAnalyticsBundle() : generateDemoAnalyticsBundle();
}
