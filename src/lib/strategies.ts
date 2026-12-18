import type { PlaybookSetup } from "@/lib/types";

/**
 * Curated Apple-inspired dot palette for user strategies / setups.
 * Balanced luminance against dark (#121216) and light (#f7f7f9) surfaces.
 */
export const STRATEGY_DOT_COLORS = [
  "#d8b36a", // Gold
  "#5aa9ff", // Sky blue
  "#38c793", // Emerald
  "#f28b50", // Warm amber
  "#b48bff", // Iris violet
  "#4dc6c6", // Teal
  "#f0719b", // Rose
  "#818cf8", // Indigo
] as const;

function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic dot color for a strategy/setup (explicit color wins). */
export function strategyColor(
  setup?: Pick<PlaybookSetup, "id" | "name" | "color"> | null,
): string {
  if (!setup) return STRATEGY_DOT_COLORS[0];
  if (setup.color && setup.color.trim()) return setup.color;
  const seed = setup.id || setup.name || "";
  if (!seed) return STRATEGY_DOT_COLORS[0];
  return STRATEGY_DOT_COLORS[hashString(seed) % STRATEGY_DOT_COLORS.length];
}

/** Pick the next unused dot color when creating a new strategy inline. */
export function nextStrategyColor(existing: PlaybookSetup[]): string {
  const used = new Set(existing.map((s) => strategyColor(s).toLowerCase()));
  const unused = STRATEGY_DOT_COLORS.find((c) => !used.has(c.toLowerCase()));
  return unused ?? STRATEGY_DOT_COLORS[existing.length % STRATEGY_DOT_COLORS.length];
}

export interface ResolvedStrategy {
  id: string;
  name: string;
  color: string;
}

/**
 * Resolve display metadata (live playbook name/color or stored snapshot) for a replay session.
 */
export function resolveReplayStrategy(
  strategyId: string | null | undefined,
  strategyName: string | null | undefined,
  setups: PlaybookSetup[],
): ResolvedStrategy | null {
  const cleanId = strategyId?.trim() || "";
  const cleanName = strategyName?.trim() || "";
  if (!cleanId && !cleanName) return null;

  const matched =
    (cleanId ? setups.find((s) => s.id === cleanId) : undefined) ??
    (cleanName
      ? setups.find((s) => s.name.trim().toLowerCase() === cleanName.toLowerCase())
      : undefined);

  if (matched) {
    return {
      id: matched.id,
      name: matched.name,
      color: strategyColor(matched),
    };
  }

  return {
    id: cleanId || cleanName,
    name: cleanName || "Strategy",
    color: strategyColor({ id: cleanId || cleanName, name: cleanName || cleanId }),
  };
}

function formatShortIsoDate(isoDate: string, includeYear: boolean): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    ...(includeYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(date);
}

/**
 * Default replay name when the user leaves the Name field blank:
 * "{Instrument} · {from} – {to}"
 */
export function formatAutoReplayName(
  instruments: string[],
  fromDate: string,
  toDate: string,
): string {
  const primary = instruments[0]?.trim() || "Replay";
  const head =
    instruments.length <= 1
      ? primary
      : instruments.length === 2
        ? `${primary}, ${instruments[1]}`
        : `${primary} +${instruments.length - 1}`;

  if (!fromDate || !toDate) return head;

  const fromYear = fromDate.slice(0, 4);
  const toYear = toDate.slice(0, 4);
  const currentYear = String(new Date().getUTCFullYear());
  const includeYear = fromYear !== toYear || (fromYear !== currentYear && toYear !== currentYear);

  const fromLabel = formatShortIsoDate(fromDate, includeYear);
  const toLabel = formatShortIsoDate(toDate, includeYear);
  return `${head} · ${fromLabel} – ${toLabel}`;
}
