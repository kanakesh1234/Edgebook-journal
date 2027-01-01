"use client";

import React from "react";

export type MarketStateId = "consolidation" | "expansion" | "retracement" | "reversal";

export interface MarketStateToken {
  id: MarketStateId;
  label: string;
  shortLabel: string;
  /** Primary stroke / text accent */
  color: string;
  /** Subtle tinted fill for chart zones & quiet badges */
  tint: string;
  /** Hairline border tint */
  border: string;
  /** Coupled ICT tool from Month 1 Lesson 1 */
  ictTool: string;
}

/**
 * Single fixed color + icon grammar for the four ICT market states.
 * Used identically across text badges, charts, interactive questions, and recaps.
 */
export const MARKET_STATES: Record<MarketStateId, MarketStateToken> = {
  consolidation: {
    id: "consolidation",
    label: "Consolidation",
    shortLabel: "Consolidation",
    color: "#6ea8fe",
    tint: "rgba(110, 168, 254, 0.11)",
    border: "rgba(110, 168, 254, 0.34)",
    ictTool: "Equilibrium (Bodies)",
  },
  expansion: {
    id: "expansion",
    label: "Expansion",
    shortLabel: "Expansion",
    color: "#49b675",
    tint: "rgba(73, 182, 117, 0.11)",
    border: "rgba(73, 182, 117, 0.34)",
    ictTool: "Order Block",
  },
  retracement: {
    id: "retracement",
    label: "Retracement",
    shortLabel: "Retracement",
    color: "#d8b36a",
    tint: "rgba(216, 179, 106, 0.12)",
    border: "rgba(216, 179, 106, 0.36)",
    ictTool: "Fair Value Gap / Void",
  },
  reversal: {
    id: "reversal",
    label: "Reversal",
    shortLabel: "Reversal",
    color: "#e06c75",
    tint: "rgba(224, 108, 117, 0.11)",
    border: "rgba(224, 108, 117, 0.34)",
    ictTool: "Liquidity Pool / Stop Run",
  },
};

interface IconProps {
  className?: string;
  style?: React.CSSProperties;
}

const BASE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

/** Parallel range rails with a centered equilibrium dot */
export function ConsolidationIcon({ className = "h-4 w-4", style }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" {...BASE}>
      <path d="M4 7.5h16" />
      <path d="M4 16.5h16" />
      <path d="M6 12h4.2M13.8 12H18" strokeDasharray="1.5 2.5" opacity="0.7" />
      <circle cx="12" cy="12" r="1.75" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Crisp upward-right displacement impulse arrow */
export function ExpansionIcon({ className = "h-4 w-4", style }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" {...BASE}>
      <path d="M4 17.5 19 6.5" />
      <path d="M12.5 6.5H19V13" />
    </svg>
  );
}

/** Orderly pullback stepping back into range */
export function RetracementIcon({ className = "h-4 w-4", style }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" {...BASE}>
      <path d="M4 15.5 11.5 8l4.5 4.5" />
      <path d="M16 12.5 20 8.5" opacity="0.45" />
      <path d="M11.5 12.5H16V8" />
    </svg>
  );
}

/** Sweep above level and sharp U-turn reversal */
export function ReversalIcon({ className = "h-4 w-4", style }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} style={style} aria-hidden="true" {...BASE}>
      <path d="M5 17V9.5a4.5 4.5 0 0 1 9 0V17" />
      <path d="m10.5 13.5 3.5 3.5 3.5-3.5" />
    </svg>
  );
}

export function MarketStateIcon({
  state,
  className = "h-4 w-4",
  colored = true,
}: {
  state: MarketStateId;
  className?: string;
  colored?: boolean;
}) {
  const style = colored ? { color: MARKET_STATES[state].color } : undefined;
  switch (state) {
    case "consolidation":
      return <ConsolidationIcon className={className} style={style} />;
    case "expansion":
      return <ExpansionIcon className={className} style={style} />;
    case "retracement":
      return <RetracementIcon className={className} style={style} />;
    case "reversal":
      return <ReversalIcon className={className} style={style} />;
  }
}

export function MarketStateBadge({
  state,
  showTool = false,
  className = "",
}: {
  state: MarketStateId;
  showTool?: boolean;
  className?: string;
}) {
  const meta = MARKET_STATES[state];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium tracking-[-0.005em] ${className}`}
      style={{
        color: meta.color,
        backgroundColor: meta.tint,
        border: `1px solid ${meta.border}`,
      }}
    >
      <MarketStateIcon state={state} className="h-3.5 w-3.5 shrink-0" colored={false} />
      <span>{meta.label}</span>
      {showTool && <span className="opacity-75">· {meta.ictTool}</span>}
    </span>
  );
}

/* ---------- Matching UI icons (same 1.75px stroke grammar) ---------- */

export function CloseIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  );
}

export function CheckIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function ArrowRightIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

export function ArrowDownIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="M12 5v14M6 13l6 6 6-6" />
    </svg>
  );
}

export function TargetIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function BookIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="M4.5 5.5h5.75A3.25 3.25 0 0 1 13.5 8.75V19a2.5 2.5 0 0 0-2.5-2.5H4.5V5.5Z" />
      <path d="M19.5 5.5h-5.75a3.25 3.25 0 0 0-3.25 3.25V19a2.5 2.5 0 0 1 2.5-2.5h6.5V5.5Z" />
    </svg>
  );
}

export function LayersIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="m12 3.5 8.5 4.5-8.5 4.5L3.5 8 12 3.5Z" />
      <path d="m3.5 12.2 8.5 4.5 8.5-4.5" />
      <path d="m3.5 16.4 8.5 4.5 8.5-4.5" />
    </svg>
  );
}

export function RotateCcwIcon({ className = "h-4 w-4" }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...BASE}>
      <path d="M4 10a8 8 0 1 1 2.3 5.7" />
      <path d="M4 4.5V10h5.5" />
    </svg>
  );
}
