import type { JournalSettings, TradePlan } from "@/lib/types";

/**
 * Remove every trace of the given trades from settings + plans:
 *  - Matrix per-trade state (attempts, stars, due dates, bookmarks, predictions)
 *  - Practise per-trade accuracy (`matrix:<id>` keys)
 * Plans that were executed as one of these trades go back to "planned".
 * Pure function — the store decides when to persist.
 */
export function purgeTradeTraces(
  ids: ReadonlySet<string>,
  settings: JournalSettings,
  plans: TradePlan[],
): { settings: JournalSettings; plans: TradePlan[] } {
  const next: JournalSettings = { ...settings };

  const matrix = settings.matrixProgress;
  if (matrix?.tradeStates) {
    const tradeStates = Object.fromEntries(Object.entries(matrix.tradeStates).filter(([id]) => !ids.has(id)));
    next.matrixProgress = { ...matrix, tradeStates };
  }

  const practice = settings.practiceProgress;
  if (practice?.modePerformance) {
    const modePerformance = Object.fromEntries(
      Object.entries(practice.modePerformance).filter(([key]) => !(key.startsWith("matrix:") && ids.has(key.slice(7)))),
    );
    next.practiceProgress = { ...practice, modePerformance };
  }

  if (practice?.revision) {
    next.practiceProgress = { ...(next.practiceProgress ?? practice), revision: Object.fromEntries(Object.entries(practice.revision).filter(([, v]) => !v.trade || !ids.has(v.trade))) };
  }

  if (settings.aiBrain?.minato?.memory?.items) {
    const items = settings.aiBrain.minato.memory.items;
    const nextItems: typeof items = {};
    let changed = false;
    for (const [k, item] of Object.entries(items)) {
      const filteredEv = (item.evidence ?? []).filter((ev) => !(ev.entryId && ids.has(ev.entryId)));
      const hadMatch = filteredEv.length !== (item.evidence ?? []).length || (item.links ?? []).some((l) => ids.has(l));
      if (hadMatch) changed = true;
      // Drop episodic memories tied solely to deleted trades; strip deleted refs from other items.
      if (hadMatch && item.kind === "episodic" && filteredEv.length === 0) continue;
      nextItems[k] = hadMatch
        ? { ...item, evidence: filteredEv, links: (item.links ?? []).filter((l) => !ids.has(l)) }
        : item;
    }
    if (changed) {
      next.aiBrain = {
        ...settings.aiBrain,
        minato: {
          ...settings.aiBrain.minato,
          memory: {
            ...settings.aiBrain.minato.memory,
            items: nextItems,
            cursor: { ...settings.aiBrain.minato.memory.cursor, sig: "" },
          },
        },
      };
    }
  }

  const nextPlans = plans.map((p) =>
    p.linkedTradeId && ids.has(p.linkedTradeId) ? { ...p, linkedTradeId: undefined, status: "planned" as const } : p,
  );
  return { settings: next, plans: nextPlans };
}
