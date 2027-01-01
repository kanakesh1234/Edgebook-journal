"use client";

import { useCallback, useEffect, useState } from "react";

export type LabTimeframe = "1w" | "1m" | "all";
export type LabDensity = "comfortable" | "compact";

export type LabModuleId =
  | "health"
  | "equity"
  | "alerts"
  | "propNet"
  | "playbook"
  | "recentTrades"
  | "backtesting";

export interface LabModuleMeta {
  id: LabModuleId;
  label: string;
  description: string;
  group: "primary" | "secondary";
}

export const LAB_MODULES: LabModuleMeta[] = [
  { id: "health", label: "Account Health", description: "Balance ring, net P&L, and drawdown telemetry", group: "primary" },
  { id: "equity", label: "Equity Curve", description: "Cumulative balance curve for the selected period", group: "primary" },
  { id: "alerts", label: "At-Risk Alerts", description: "Accounts close to drawdown or daily limits", group: "secondary" },
  { id: "propNet", label: "Prop Net", description: "Fees spent vs. payouts across all firms", group: "secondary" },
  { id: "playbook", label: "Playbook", description: "Top defined setups and execution stats", group: "secondary" },
  { id: "recentTrades", label: "Recent Trades", description: "Latest logged trades on this account", group: "secondary" },
  { id: "backtesting", label: "Backtesting Resume", description: "Quick jump back into your latest replay", group: "secondary" },
];

export const DEFAULT_MODULE_ORDER: LabModuleId[] = LAB_MODULES.map((m) => m.id);

export interface LabPrefs {
  timeframe: LabTimeframe;
  density: LabDensity;
  moduleOrder: LabModuleId[];
  hiddenModules: LabModuleId[];
}

export const DEFAULT_LAB_PREFS: LabPrefs = {
  timeframe: "all",
  density: "comfortable",
  moduleOrder: DEFAULT_MODULE_ORDER,
  hiddenModules: [],
};

const STORAGE_KEY = "edgebook-lab-prefs-v1";

function sanitizePrefs(raw: unknown): LabPrefs {
  if (!raw || typeof raw !== "object") return DEFAULT_LAB_PREFS;
  const obj = raw as Record<string, unknown>;
  const timeframe: LabTimeframe =
    obj.timeframe === "1w" || obj.timeframe === "1m" || obj.timeframe === "all" ? obj.timeframe : "all";
  const density: LabDensity =
    obj.density === "compact" || obj.density === "comfortable" ? obj.density : "comfortable";

  const validSet = new Set<LabModuleId>(DEFAULT_MODULE_ORDER);
  const rawOrder = Array.isArray(obj.moduleOrder) ? obj.moduleOrder : [];
  const seen = new Set<LabModuleId>();
  const moduleOrder: LabModuleId[] = [];
  for (const item of rawOrder) {
    if (typeof item === "string" && validSet.has(item as LabModuleId) && !seen.has(item as LabModuleId)) {
      seen.add(item as LabModuleId);
      moduleOrder.push(item as LabModuleId);
    }
  }
  for (const id of DEFAULT_MODULE_ORDER) {
    if (!seen.has(id)) moduleOrder.push(id);
  }

  const rawHidden = Array.isArray(obj.hiddenModules) ? obj.hiddenModules : [];
  const hiddenModules: LabModuleId[] = [];
  for (const item of rawHidden) {
    if (typeof item === "string" && validSet.has(item as LabModuleId) && !hiddenModules.includes(item as LabModuleId)) {
      hiddenModules.push(item as LabModuleId);
    }
  }

  return { timeframe, density, moduleOrder, hiddenModules };
}

export function useLabPrefs() {
  const [prefs, setPrefs] = useState<LabPrefs>(DEFAULT_LAB_PREFS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) setPrefs(sanitizePrefs(JSON.parse(saved)));
    } catch {
      // ignore storage errors
    } finally {
      setHydrated(true);
    }
  }, []);

  const persist = useCallback((next: LabPrefs) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore quota / private mode errors
    }
  }, []);

  const update = useCallback(
    (updater: (prev: LabPrefs) => LabPrefs) => {
      setPrefs((prev) => {
        const next = updater(prev);
        persist(next);
        return next;
      });
    },
    [persist],
  );

  const setTimeframe = useCallback((timeframe: LabTimeframe) => {
    update((p) => ({ ...p, timeframe }));
  }, [update]);

  const setDensity = useCallback((density: LabDensity) => {
    update((p) => ({ ...p, density }));
  }, [update]);

  const toggleModule = useCallback((id: LabModuleId) => {
    update((p) => {
      const hidden = p.hiddenModules.includes(id)
        ? p.hiddenModules.filter((m) => m !== id)
        : [...p.hiddenModules, id];
      return { ...p, hiddenModules: hidden };
    });
  }, [update]);

  const moveModule = useCallback((id: LabModuleId, dir: -1 | 1) => {
    update((p) => {
      const idx = p.moduleOrder.indexOf(id);
      if (idx === -1) return p;
      const target = idx + dir;
      if (target < 0 || target >= p.moduleOrder.length) return p;
      const nextOrder = [...p.moduleOrder];
      const [item] = nextOrder.splice(idx, 1);
      nextOrder.splice(target, 0, item);
      return { ...p, moduleOrder: nextOrder };
    });
  }, [update]);

  const resetPrefs = useCallback(() => {
    setPrefs(DEFAULT_LAB_PREFS);
    persist(DEFAULT_LAB_PREFS);
  }, [persist]);

  const isCustomized =
    hydrated &&
    (prefs.density !== DEFAULT_LAB_PREFS.density ||
      prefs.hiddenModules.length > 0 ||
      prefs.moduleOrder.some((id, i) => id !== DEFAULT_MODULE_ORDER[i]));

  return {
    prefs,
    setTimeframe,
    setDensity,
    toggleModule,
    moveModule,
    resetPrefs,
    isCustomized,
  };
}
