/* ------------------------------------------------------------------ */
/*  Concept Engine — Core Types (Pure, UI-Independent)                 */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";

export type ConceptTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1D" | "1W";
export type ConceptDirection = "bullish" | "bearish" | "neutral";
export type ConceptStatus =
  | "active"
  | "touched"
  | "mitigated"
  | "inverted"
  | "swept"
  | "expired";

export type ConceptCategory =
  | "liquidity"
  | "structure"
  | "fvg"
  | "blocks"
  | "smt"
  | "sessions";

export type ConceptType =
  // Structure & Ranges
  | "swing_high"
  | "swing_low"
  | "ith"
  | "itl"
  | "mss"
  | "displacement"
  | "dealing_range"
  | "ote_zone"
  // Liquidity
  | "bsl"
  | "ssl"
  | "eqh"
  | "eql"
  | "pdh"
  | "pdl"
  | "pwh"
  | "pwl"
  | "pwc"
  | "pdc"
  | "lookback_high"
  | "lookback_low"
  | "session_high"
  | "session_low"
  | "ny_high"
  | "ny_low"
  | "rth_org_gap"
  | "midnight_open"
  // PD Arrays
  | "bisi"
  | "sibi"
  | "ifvg"
  | "fpfvg"
  | "order_block"
  | "breaker_block"
  | "mitigation_block"
  // Tier 2 PD Arrays
  | "rejection_block"
  | "propulsion_block"
  | "vacuum_block"
  | "suspension_block"
  | "liquidity_void"
  | "volume_imbalance"
  // Tier 2 Index Futures Session Clocks
  | "ny_open_930"
  | "settle_window"
  | "opening_range"
  | "session_am"
  | "session_lunch"
  | "session_pm"
  // Tier 3 Intermarket
  | "smt_divergence";

export interface ConceptAnchor {
  t1: number;
  p1: number;
  t2: number;
  p2: number;
  corrT1?: number;
  corrP1?: number;
  corrT2?: number;
  corrP2?: number;
}

export interface SuspensionVoidBounds {
  upper: { high: number; low: number };
  lower: { high: number; low: number };
}

export interface SmtMetadata {
  sweeperSymbol: string;
  nonSweeperSymbol: string;
  tfWeight: number;
  recencyScore: number;
  proximityScore: number;
  totalScore: number;
  ageHours: number;
}

export interface SmtConflictInfo {
  hasConflict: boolean;
  winnerTf: ConceptTimeframe;
  winnerDirection: "bullish" | "bearish";
  loserTf: ConceptTimeframe;
  loserDirection: "bullish" | "bearish";
  summary: string;
}

export interface SmtSuiteResult {
  primarySymbol: string;
  pairedSymbol: string | null;
  /** SMT ConceptObjects projected onto the primary instrument pane. */
  primaryConcepts: ConceptObject[];
  /** SMT ConceptObjects projected onto the paired instrument pane. */
  peerConcepts: ConceptObject[];
  /** Zero-lookahead SMT reaction notes for the primary pane. */
  primaryReactions: ReactionEvent[];
  /** Zero-lookahead SMT reaction notes for the paired pane. */
  peerReactions: ReactionEvent[];
  /** Active HTF SMTs (1D, 4h, 1h, 15m) sorted by timeframe rank then score. */
  activeHtfSmts: ConceptObject[];
  /** Most recent confirmed 1m SMT divergence (if any). */
  latest1mSmt: ConceptObject | null;
  /** Winning HTF direction after higher-TF precedence resolution. */
  dominantHtfDirection: "bullish" | "bearish" | null;
  /** Combined score of all active HTF SMTs aligned with dominantHtfDirection. */
  alignedHtfScore: number;
  /** Populated when two active HTF SMTs point in opposite directions. */
  conflict: SmtConflictInfo | null;
}

export interface ConceptObject {
  id: string;
  symbol: string;
  correlatedSymbol?: string;
  type: ConceptType;
  category: ConceptCategory;
  timeframe: ConceptTimeframe;
  direction: ConceptDirection;
  status: ConceptStatus;

  /** Visual start timestamp (Unix seconds). */
  startTime: number;
  /** Null while actively carried forward to replayTime; set when terminated/swept/expired. */
  endTime: number | null;
  /** Earliest timestamp at which this concept is knowable with ZERO lookahead. */
  confirmedAt: number;
  /** Timestamp when swept, mitigated, or inverted (never > replayTime). */
  mitigatedAt?: number;

  /** Price bounds (for lines, high === low). */
  high: number;
  low: number;
  /** Consequent Encroachment (50% of FVG/ORG/Suspension) or Mean Threshold (50% of OB body). */
  midpoint?: number;
  /** For Dealing Range / OTE or SMT slope lines. */
  anchors?: ConceptAnchor;
  /** Connected upper and lower void bounds for Suspension Blocks. */
  suspensionVoids?: SuspensionVoidBounds;
  /** Optional extra levels (e.g. OTE 62%, 70.5%, 79%). */
  levels?: Array<{ label: string; price: number }>;

  /** Qualification flag (e.g. FPFVG must sweep nearby 1m liquidity; false = draw faded). */
  qualified?: boolean;
  /** Trading-day age computed relative to replayTime (0 = same day). */
  ageTradingDays?: number;
  /** Structured SMT metadata when type === "smt_divergence". */
  smtMeta?: SmtMetadata;
  /** Dynamic display label, e.g. "Mon FPFVG, 3d old" or "4H Bear OB". */
  label: string;
  /** Concise machine-generated reason why this concept was flagged. */
  reason: string;
  /** Exact mentor lecture/month citation. */
  lectureRef: string;
  /** Optional origin concept ID (e.g. IFVG referencing the FVG it inverted). */
  originConceptId?: string;
  /** Visual & collision-avoidance priority (1 = subtle, 10 = highest). */
  priority: number;
}

export interface SignalLogEntry {
  id: string;
  conceptId: string;
  symbol: string;
  timeframe: ConceptTimeframe;
  type: ConceptType;
  direction: ConceptDirection;
  time: number;
  price: number;
  label: string;
  reason: string;
  source: "smt_filtered" | "ltf_pulse";
}

export type ReactionKind =
  | "tap"
  | "ce_respect"
  | "mt_respect"
  | "sweep_reject"
  | "inversion"
  | "invalidation"
  | "smt_confirm";

export interface ReactionEvent {
  id: string;
  conceptId: string;
  symbol: string;
  time: number;
  price: number;
  kind: ReactionKind;
  headline: string;
  detail: string;
  confluenceIds: string[];
}

export interface ConceptEngineInput {
  symbol: string;
  /** Strictly sliced candles up to replayTime per timeframe (or 1m base + HTF arrays). */
  candlesByTimeframe: Partial<Record<ConceptTimeframe, readonly CandleData[]>>;
  /** Current replay timestamp in Unix seconds. */
  replayTime: number;
  /** Minimum price increment for the symbol (e.g. 0.25 for MNQ). */
  tickSize: number;
}

export interface ConceptEngineSnapshot {
  symbol: string;
  replayTime: number;
  concepts: ConceptObject[];
  reactions: ReactionEvent[];
}
