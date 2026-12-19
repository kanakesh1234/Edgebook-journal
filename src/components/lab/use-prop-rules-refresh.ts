"use client";

import { useEffect } from "react";
import { useApp } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { presetById } from "@/lib/prop-presets";
import {
  adaptBacktestConfigToPreset,
  applyPropRefreshState,
  computeNextRefreshAt,
  isPropRefreshDue,
  loadPropRefreshState,
  reconcileChallengesWithPresets,
  type PropRefreshState,
} from "@/lib/prop-refresh";

const MAX_TIMEOUT_MS = 24 * 60 * 60 * 1000;

function reconcileAppAndBacktest(): void {
  const appState = useApp.getState();
  const challenges = appState.settings?.challenges ?? [];
  if (challenges.length > 0) {
    const { challenges: nextChallenges, updatedCount } = reconcileChallengesWithPresets(challenges);
    if (updatedCount > 0) {
      appState.updateSettings({ challenges: nextChallenges });
    }
  }

  const bt = useBacktest.getState();
  if (bt.config?.accountType === "prop" && bt.config.propRules?.presetId && !bt.config.propRules.rulesCustomized) {
    const preset = presetById(bt.config.propRules.presetId);
    if (preset) {
      const { config: nextConfig, changed } = adaptBacktestConfigToPreset(bt.config, preset);
      if (changed) {
        useBacktest.setState({ config: nextConfig });
      }
    }
  }
}

async function fetchAndApplyRefresh(): Promise<PropRefreshState | null> {
  try {
    const res = await fetch("/api/prop-rules/refresh", { method: "POST" });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<PropRefreshState> & { ok?: boolean };
    if (!data || !data.nextRefreshAt) return null;
    const state: PropRefreshState = {
      lastRefreshedAt: data.lastRefreshedAt ?? new Date().toISOString(),
      nextRefreshAt: data.nextRefreshAt,
      presetOverrides: data.presetOverrides ?? {},
      firmVerifiedAt: data.firmVerifiedAt ?? {},
      checkedFirms: data.checkedFirms,
      reachableFirms: data.reachableFirms,
    };
    applyPropRefreshState(state);
    reconcileAppAndBacktest();
    return state;
  } catch {
    return null;
  }
}

/**
 * Automatically refreshes prop firm rules daily at the scheduled rollover time
 * and auto-adapts existing/new accounts and non-customized backtesting rules.
 */
export function usePropRulesAutoRefresh(): void {
  const status = useApp((s) => s.status);

  useEffect(() => {
    if (status !== "authenticated") return;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;

    const scheduleNext = (nextRefreshAt: string) => {
      if (cancelled) return;
      if (timerId) clearTimeout(timerId);
      const targetMs = Date.parse(nextRefreshAt);
      const delay = Number.isFinite(targetMs)
        ? Math.min(MAX_TIMEOUT_MS, Math.max(5_000, targetMs - Date.now() + 1_000))
        : MAX_TIMEOUT_MS;
      timerId = setTimeout(() => {
        void runCycle();
      }, delay);
    };

    const runCycle = async () => {
      if (cancelled) return;
      const existing = loadPropRefreshState();
      if (existing) {
        applyPropRefreshState(existing);
      }
      reconcileAppAndBacktest();

      if (isPropRefreshDue(existing)) {
        const updated = await fetchAndApplyRefresh();
        if (!cancelled) {
          scheduleNext(updated?.nextRefreshAt ?? computeNextRefreshAt());
        }
      } else if (existing) {
        scheduleNext(existing.nextRefreshAt);
      }
    };

    void runCycle();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [status]);
}
