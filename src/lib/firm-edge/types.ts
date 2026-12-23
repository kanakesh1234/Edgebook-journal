import type { PropPayoutPolicy } from "@/lib/backtesting/types";
import type { PropPreset, PropPresetOverride } from "@/lib/prop-presets";

export type FirmEdgeMarket = "futures" | "cfd" | "perps";

export type DifficultyLevel = "easy" | "moderate" | "hard";

export type RankingBasis = "monte_carlo" | "rules_only";

export interface ReviewSourceLink {
  name: string;
  url: string;
  kind: "trustpilot" | "official_rules" | "community";
}

export interface FirmReviewRecord {
  firmId: string;
  rating: number | null;
  reviewCount: number | null;
  payoutComplaints: number | null;
  fetchedAt: string | null;
  source: "trustpilot_api" | "link_only";
  status: "ok" | "link_only" | "error";
  note: string | null;
  links: ReviewSourceLink[];
}

export interface RuleDiffField {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface PendingRuleChange {
  id: string;
  firmId: string;
  firmName: string;
  presetId: string;
  planName: string;
  detectedAt: string;
  sourceUrl: string | null;
  changes: RuleDiffField[];
  overridePatch: PropPresetOverride;
}

export interface FirmEdgeSnapshot {
  version: number;
  lastAttemptedAt: string | null;
  lastSucceededAt: string | null;
  nextRefreshAt: string;
  fetchStatus: "ok" | "partial" | "failed" | "idle";
  lastError: string | null;
  reviewsByFirm: Record<string, FirmReviewRecord>;
  approvedRuleOverrides: Record<string, PropPresetOverride>;
  pendingRuleChanges: PendingRuleChange[];
}

export interface VerifiedPlanSpec {
  id: string;
  firmId: string;
  firmName: string;
  market: FirmEdgeMarket;
  planName: string;
  sizeLabel: string;
  startingBalance: number;
  isInstantFunded: boolean;
  evalPhases: PropPreset[];
  fundedPreset: PropPreset | null;
  payoutPolicy: PropPayoutPolicy;
  evalFeeUsd: number;
  billingModel: "monthly" | "one_time";
  activationFeeUsd: number;
  resetFeeUsd: number;
  verifiedAt: string;
  officialSources: string[];
  accent: string;
  monogram: string;
}

export interface MonteCarloMetrics {
  iterations: number;
  passRatePct: number;
  firstPayoutRatePct: number;
  medianDaysToPayout: number | null;
  expectedValueUsd: number;
  expectedAttempts: number;
  expectedResets: number;
  expectedFeesUsd: number;
  avgNetPayoutUsd: number;
  planRiskPerDayUsd: number;
}

export interface RulesScoreBreakdown {
  drawdownScore: number;
  targetRatioScore: number;
  payoutTermsScore: number;
  frictionScore: number;
  feeEfficiencyScore: number;
  total: number;
}

export interface FirmEdgeRankItem {
  rank: number;
  plan: VerifiedPlanSpec;
  score: number;
  evScore: number | null;
  rulesScore: RulesScoreBreakdown;
  trustScore: number | null;
  difficulty: DifficultyLevel;
  simulation: MonteCarloMetrics | null;
  review: FirmReviewRecord;
  hasPendingRuleChange: boolean;
  pendingChanges: PendingRuleChange[];
  otherPlans: FirmEdgeRankItem[];
}

export interface FirmEdgeFormulaMeta {
  basis: RankingBasis;
  evWeightPct: number;
  trustWeightPct: number;
  minTradesRequired: number;
  iterations: number;
  maxAttempts: number;
  summary: string;
}

export interface FirmEdgeMarketRanking {
  market: FirmEdgeMarket;
  basis: RankingBasis;
  insufficientData: boolean;
  tradeCount: number;
  minTradesRequired: number;
  hero: FirmEdgeRankItem | null;
  rows: FirmEdgeRankItem[];
  allItems: FirmEdgeRankItem[];
  formula: FirmEdgeFormulaMeta;
}
