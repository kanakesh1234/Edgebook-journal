"use client";

import { create } from "zustand";
import type { DensityMode } from "./config";
import type { ConceptCategory, ConceptTimeframe } from "./types";

const STORAGE_KEY = "edgebook:concept-engine:ui:v2";

export type TeachingMode = "learn" | "practice";

export interface ConceptUiState {
  /** Master feature flag — OFF keeps v1 backtesting 100% untouched. */
  enabled: boolean;
  /** Learn (concepts + notes visible) vs Practice (hidden until Reveal & Compare). */
  mode: TeachingMode;
  /** In Practice mode, true when trader clicks "Reveal & Compare". */
  practiceRevealed: boolean;
  /** Overlay density preset driving config-backed caps & pruning. */
  density: DensityMode;
  /** Show chart-anchored plain-language reaction notes. */
  showReactionNotes: boolean;
  /** Guided NY 9:30 Open Checklist + Trade Coach drawer visibility. */
  checklistOpen: boolean;
  categories: Record<ConceptCategory, boolean>;
  timeframes: Record<ConceptTimeframe, boolean>;
  showSwept: boolean;
  showUnqualifiedFpfvg: boolean;
  setEnabled: (enabled: boolean) => void;
  toggleEnabled: () => void;
  setMode: (mode: TeachingMode) => void;
  setPracticeRevealed: (revealed: boolean) => void;
  togglePracticeRevealed: () => void;
  setDensity: (density: DensityMode) => void;
  setShowReactionNotes: (show: boolean) => void;
  setChecklistOpen: (open: boolean) => void;
  toggleChecklist: () => void;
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

function isDensity(v: unknown): v is DensityMode {
  return v === "minimal" || v === "normal" || v === "full";
}

function isMode(v: unknown): v is TeachingMode {
  return v === "learn" || v === "practice";
}

function loadInitial(): Partial<ConceptUiState> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : true,
      mode: isMode(parsed.mode) ? parsed.mode : "learn",
      density: isDensity(parsed.density) ? parsed.density : "normal",
      showReactionNotes:
        typeof parsed.showReactionNotes === "boolean" ? parsed.showReactionNotes : true,
      checklistOpen:
        typeof parsed.checklistOpen === "boolean" ? parsed.checklistOpen : true,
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
        mode: s.mode,
        density: s.density,
        showReactionNotes: s.showReactionNotes,
        checklistOpen: s.checklistOpen,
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
  mode: init.mode ?? "learn",
  practiceRevealed: false,
  density: init.density ?? "normal",
  showReactionNotes: init.showReactionNotes ?? true,
  checklistOpen: init.checklistOpen ?? true,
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
  setMode: (mode) =>
    set((s) => {
      const next = { ...s, mode, practiceRevealed: false };
      persist(next);
      return next;
    }),
  setPracticeRevealed: (practiceRevealed) => set({ practiceRevealed }),
  togglePracticeRevealed: () => set((s) => ({ practiceRevealed: !s.practiceRevealed })),
  setDensity: (density) =>
    set((s) => {
      const next = { ...s, density };
      persist(next);
      return next;
    }),
  setShowReactionNotes: (showReactionNotes) =>
    set((s) => {
      const next = { ...s, showReactionNotes };
      persist(next);
      return next;
    }),
  setChecklistOpen: (checklistOpen) =>
    set((s) => {
      const next = { ...s, checklistOpen };
      persist(next);
      return next;
    }),
  toggleChecklist: () =>
    set((s) => {
      const next = { ...s, checklistOpen: !s.checklistOpen };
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
