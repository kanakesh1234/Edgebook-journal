"use client";

import { create } from "zustand";
import type { ConceptCategory, ConceptTimeframe } from "./types";

const STORAGE_KEY = "edgebook:concept-engine:ui:v1";

export interface ConceptUiState {
  /** Master feature flag — OFF keeps v1 backtesting 100% untouched. */
  enabled: boolean;
  categories: Record<ConceptCategory, boolean>;
  timeframes: Record<ConceptTimeframe, boolean>;
  showSwept: boolean;
  showUnqualifiedFpfvg: boolean;
  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  toggleCategory: (cat: ConceptCategory) => void;
  toggleTimeframe: (tf: ConceptTimeframe) => void;
  setShowSwept: (show: boolean) => void;
  setShowUnqualifiedFpfvg: (show: boolean) => void;
}

const DEFAULT_CATEGORIES: Record<ConceptCategory, boolean> = {
  liquidity: true,
  fvg: true,
  blocks: true,
  structure: true,
  smt: true,
  sessions: true,
};

const DEFAULT_TIMEFRAMES: Record<ConceptTimeframe, boolean> = {
  "1m": true,
  "5m": true,
  "15m": true,
  "1h": true,
  "4h": true,
  "1D": true,
  "1W": true,
};

function loadInitial(): Partial<Pick<ConceptUiState, "enabled" | "categories" | "timeframes" | "showSwept" | "showUnqualifiedFpfvg">> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
      categories: { ...DEFAULT_CATEGORIES, ...(parsed.categories ?? {}) },
      timeframes: { ...DEFAULT_TIMEFRAMES, ...(parsed.timeframes ?? {}) },
      showSwept: typeof parsed.showSwept === "boolean" ? parsed.showSwept : false,
      showUnqualifiedFpfvg:
        typeof parsed.showUnqualifiedFpfvg === "boolean" ? parsed.showUnqualifiedFpfvg : true,
    };
  } catch {
    return {};
  }
}

function persist(s: ConceptUiState) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        enabled: s.enabled,
        categories: s.categories,
        timeframes: s.timeframes,
        showSwept: s.showSwept,
        showUnqualifiedFpfvg: s.showUnqualifiedFpfvg,
      }),
    );
  } catch {
    /* ignore quota errors */
  }
}

const init = loadInitial();

export const useConceptEngineUI = create<ConceptUiState>((set) => ({
  enabled: init.enabled ?? true,
  categories: init.categories ?? DEFAULT_CATEGORIES,
  timeframes: init.timeframes ?? DEFAULT_TIMEFRAMES,
  showSwept: init.showSwept ?? false,
  showUnqualifiedFpfvg: init.showUnqualifiedFpfvg ?? true,
  setEnabled: (enabled) =>
    set((s) => {
      const next = { ...s, enabled };
      persist(next);
      return next;
    }),
  toggleEnabled: () =>
    set((s) => {
      const next = { ...s, enabled: !s.enabled };
      persist(next);
      return next;
    }),
  toggleCategory: (cat) =>
    set((s) => {
      const next = { ...s, categories: { ...s.categories, [cat]: !s.categories[cat] } };
      persist(next);
      return next;
    }),
  toggleTimeframe: (tf) =>
    set((s) => {
      const next = { ...s, timeframes: { ...s.timeframes, [tf]: !s.timeframes[tf] } };
      persist(next);
      return next;
    }),
  setShowSwept: (showSwept) =>
    set((s) => {
      const next = { ...s, showSwept };
      persist(next);
      return next;
    }),
  setShowUnqualifiedFpfvg: (showUnqualifiedFpfvg) =>
    set((s) => {
      const next = { ...s, showUnqualifiedFpfvg };
      persist(next);
      return next;
    }),
}));
