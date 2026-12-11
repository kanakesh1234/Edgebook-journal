/**
 * AUTOMATIC MACRO NEWS INTELLIGENCE & EVENT-TO-TRADE ASSOCIATION ENGINE
 *
 * Pure, deterministic, DST-aware (`America/New_York`) module for:
 *  1. Normalizing & idempotently merging weekly economic calendar events
 *     (preserving historical events and updating revised actual/forecast/previous values).
 *  2. Mapping trading instruments (US index futures, FX pairs, commodities) to
 *     relevant macro currencies.
 *  3. Associating scheduled economic releases with actual trades using exact
 *     NY entry/exit timestamps, distinguishing:
 *       - close_pre_entry (0–15 min before entry)
 *       - pre_entry       (16–90 min before entry, e.g., 8:30 AM CPI -> 9:30 AM entry)
 *       - during_trade    (event occurred while position was open)
 *       - post_exit       (event occurred shortly after exit; nearby context only)
 *  4. Generating strictly factual, non-causal contextual notes.
 */

export type MacroImpact = "High" | "Medium";

export type MacroEventFamily =
  | "CPI"
  | "FOMC / Fed"
  | "NFP / Payrolls"
  | "PPI"
  | "PCE"
  | "GDP"
  | "Jobless Claims"
  | "ISM / PMI"
  | "Retail Sales"
  | "Treasury / Auctions"
  | "Consumer Sentiment"
  | "Other Macro";

export type MacroRelation = "close_pre_entry" | "pre_entry" | "during_trade" | "post_exit";

export interface MacroCalendarEvent {
  id: string;
  name: string;
  currency: string;
  impact: MacroImpact;
  /** YYYY-MM-DD in America/New_York */
  date: string;
  /** HH:MM (24-hour) in America/New_York */
  time: string;
  /** Human-readable NY time, e.g. "08:30 AM NY" */
  timeLabel: string;
  /** Original ISO timestamp when available from the feed */
  scheduledIso?: string;
  actual?: string;
  forecast?: string;
  previous?: string;
  source: "forexfactory" | "us-macro-schedule";
  eventFamily?: MacroEventFamily;
  updatedAt: number;
}

export interface MacroCalendarStore {
  events: MacroCalendarEvent[];
  lastSyncedAt?: number;
  lastStatus?: "live" | "fallback" | "error";
  lastError?: string | null;
}

export interface MacroWindowConfig {
  /** Minutes before entry considered immediate/close pre-entry (default 15). */
  closePreEntryMin: number;
  /** Minutes before entry considered post-release pre-entry environment (default 90). */
  preEntryMin: number;
  /** Minutes after exit recorded as nearby post-exit context (default 30). */
  postExitMin: number;
}

export const DEFAULT_MACRO_WINDOW_CONFIG: MacroWindowConfig = {
  closePreEntryMin: 15,
  preEntryMin: 90,
  postExitMin: 30,
};

export interface TradeMacroAssociation {
  eventId: string;
  name: string;
  currency: string;
  impact: MacroImpact;
  eventFamily: MacroEventFamily;
  /** YYYY-MM-DD in America/New_York */
  date: string;
  /** HH:MM in America/New_York */
  time: string;
  timeLabel: string;
  actual?: string;
  forecast?: string;
  previous?: string;
  relation: MacroRelation;
  /**
   * Non-negative minutes relative to the trade boundary:
   * - close_pre_entry / pre_entry: minutes BEFORE entryTime
   * - during_trade: minutes AFTER entryTime while trade was open
   * - post_exit: minutes AFTER exitTime
   */
  deltaMinutes: number;
  windowLabel: string;
  /** Factual, strictly non-causal description of the temporal relationship. */
  contextNote: string;
}

export interface TradeMacroContext {
  evaluatedAt: number;
  timezone: "America/New_York";
  instrument: string;
  relevantCurrencies: string[];
  primaryRelation: MacroRelation | "none";
  /** True only when at least one event occurred in close_pre_entry, pre_entry, or during_trade. */
  hasTradeWindowNews: boolean;
  events: TradeMacroAssociation[];
  /** Concise, factual, non-causal summary of the primary event context. */
  summaryNote?: string;
}

const KNOWN_CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY", "CAD", "AUD", "NZD", "CHF"]);

const USD_INSTRUMENT_PREFIXES = [
  "MNQ", "NQ", "MES", "ES", "MYM", "YM", "M2K", "RTY",
  "US30", "US100", "US500", "NAS100", "NDX", "SPX", "SPY", "QQQ", "IWM", "DIA",
  "GC", "MGC", "SI", "CL", "MCL", "NG", "ZB", "ZN", "ZF", "ZT", "DXY",
  "BTC", "ETH", "SOL", "XAU", "XAG",
];

/**
 * Map a trading instrument symbol (futures, equities, FX, commodities) to the
 * macro calendar currency codes that are economically relevant to it.
 */
export function inferRelevantCurrencies(instrument?: string | null): string[] {
  const raw = (instrument ?? "").trim().toUpperCase();
  if (!raw) return ["USD"];

  // Strip common exchange prefixes and futures contract suffixes (e.g. CME_MINI:MNQ1!, NQH26)
  const cleaned = raw.replace(/^[A-Z0-9_]+:/, "").replace(/[^A-Z0-9/]/g, "");
  const slashParts = cleaned.split("/").filter(Boolean);
  if (slashParts.length === 2 && KNOWN_CURRENCIES.has(slashParts[0]) && KNOWN_CURRENCIES.has(slashParts[1])) {
    return Array.from(new Set(slashParts));
  }

  // Exact 6-letter FX pair (e.g. EURUSD, GBPJPY)
  if (/^[A-Z]{6}$/.test(cleaned)) {
    const base = cleaned.slice(0, 3);
    const quote = cleaned.slice(3, 6);
    if (KNOWN_CURRENCIES.has(base) && KNOWN_CURRENCIES.has(quote)) {
      return base === quote ? [base] : [base, quote];
    }
  }

  // Known US index futures, US treasuries, commodities, crypto quoted in USD
  const alphaHead = cleaned.replace(/[0-9!]+$/, "");
  if (
    USD_INSTRUMENT_PREFIXES.some(
      (prefix) => alphaHead === prefix || cleaned.startsWith(prefix),
    )
  ) {
    return ["USD"];
  }

  // European / UK / Japanese index futures
  if (cleaned.startsWith("FDAX") || cleaned.startsWith("DAX") || cleaned.startsWith("DE40") || cleaned.startsWith("GER")) {
    return ["EUR", "USD"];
  }
  if (cleaned.startsWith("UK100") || cleaned.startsWith("FTSE")) {
    return ["GBP", "USD"];
  }
  if (cleaned.startsWith("JP225") || cleaned.startsWith("NKD") || cleaned.startsWith("NI225")) {
    return ["JPY", "USD"];
  }

  return ["USD"];
}

/** Classify a macro release title into a clean analytics family. */
export function classifyMacroEventFamily(name: string): MacroEventFamily {
  const lower = (name ?? "").toLowerCase();
  if (/\bcpi\b|consumer price/.test(lower)) return "CPI";
  if (/\bfomc\b|\bfed\b|federal funds|powell|beige book|monetary policy/.test(lower)) return "FOMC / Fed";
  if (/\bnfp\b|non-farm|nonfarm|unemployment rate|average hourly earnings|\badp\b/.test(lower)) return "NFP / Payrolls";
  if (/\bppi\b|producer price/.test(lower)) return "PPI";
  if (/\bpce\b|personal consumption/.test(lower)) return "PCE";
  if (/\bgdp\b|gross domestic/.test(lower)) return "GDP";
  if (/jobless claims|unemployment claims|initial claims/.test(lower)) return "Jobless Claims";
  if (/\bism\b|\bpmi\b|manufacturing|services/.test(lower)) return "ISM / PMI";
  if (/retail sales/.test(lower)) return "Retail Sales";
  if (/treasury|bond auction|10-y|30-y|2-y|note auction/.test(lower)) return "Treasury / Auctions";
  if (/consumer sentiment|consumer confidence|michigan|uom/.test(lower)) return "Consumer Sentiment";
  return "Other Macro";
}

function canonicalEventKey(ev: Pick<MacroCalendarEvent, "date" | "time" | "currency" | "name">): string {
  const normName = ev.name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${ev.date}|${ev.time}|${ev.currency.toUpperCase()}|${normName}`;
}

const MAX_STORED_EVENTS = 500;

/**
 * Idempotently merge incoming macro calendar events into the stored calendar.
 * - Deduplicates by canonical (date, time, currency, normalized title) key.
 * - Preserves historical events so past trades remain analyzable.
 * - Updates revised actual / forecast / previous values and prefers live ForexFactory data over fallback schedules.
 */
export function mergeMacroCalendarEvents(
  existing: MacroCalendarEvent[] = [],
  incoming: MacroCalendarEvent[] = [],
): MacroCalendarEvent[] {
  const byKey = new Map<string, MacroCalendarEvent>();

  for (const ev of existing) {
    if (!ev?.date || !ev?.time || !ev?.name) continue;
    const key = canonicalEventKey(ev);
    byKey.set(key, {
      ...ev,
      currency: (ev.currency || "USD").toUpperCase(),
      eventFamily: ev.eventFamily ?? classifyMacroEventFamily(ev.name),
    });
  }

  for (const ev of incoming) {
    if (!ev?.date || !ev?.time || !ev?.name) continue;
    const key = canonicalEventKey(ev);
    const prev = byKey.get(key);
    const normalized: MacroCalendarEvent = {
      ...ev,
      currency: (ev.currency || "USD").toUpperCase(),
      eventFamily: ev.eventFamily ?? classifyMacroEventFamily(ev.name),
    };

    if (!prev) {
      byKey.set(key, normalized);
      continue;
    }

    // Never overwrite a live ForexFactory event with a deterministic fallback schedule
    if (prev.source === "forexfactory" && normalized.source === "us-macro-schedule") {
      continue;
    }

    byKey.set(key, {
      ...prev,
      ...normalized,
      id: prev.source === "forexfactory" ? prev.id : normalized.id,
      actual: normalized.actual ?? prev.actual,
      forecast: normalized.forecast ?? prev.forecast,
      previous: normalized.previous ?? prev.previous,
      scheduledIso: normalized.scheduledIso ?? prev.scheduledIso,
      updatedAt: Math.max(prev.updatedAt ?? 0, normalized.updatedAt ?? Date.now()),
    });
  }

  const merged = [...byKey.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.name.localeCompare(b.name),
  );

  // Keep the most recent MAX_STORED_EVENTS so payload stays compact
  return merged.length > MAX_STORED_EVENTS ? merged.slice(merged.length - MAX_STORED_EVENTS) : merged;
}

/** Parse "HH:MM" (24h NY) into minutes since midnight. Returns null if invalid. */
export function parseNyTimeToMinutes(hhmm?: string | null): number | null {
  if (!hhmm || typeof hhmm !== "string") return null;
  const trimmed = hhmm.trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(trimmed);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** Build a strictly factual, non-causal contextual note for one associated macro release. */
export function buildMacroContextNote(
  ev: Pick<MacroCalendarEvent, "name" | "impact" | "timeLabel">,
  relation: MacroRelation,
  deltaMinutes: number,
): string {
  const impactLabel = ev.impact === "High" ? "High-impact" : "Medium-impact";
  const minText = deltaMinutes === 1 ? "1 minute" : `${deltaMinutes} minutes`;

  switch (relation) {
    case "close_pre_entry":
      if (deltaMinutes === 0) {
        return `${impactLabel} ${ev.name} (${ev.timeLabel}) coincided with trade entry. This trade was opened directly at the release window.`;
      }
      return `${impactLabel} ${ev.name} (${ev.timeLabel}) occurred ${minText} before entry. This trade was opened immediately after the release.`;
    case "pre_entry":
      return `${impactLabel} ${ev.name} (${ev.timeLabel}) occurred ${minText} before entry. This trade was opened during the post-release market environment.`;
    case "during_trade":
      return `${impactLabel} ${ev.name} (${ev.timeLabel}) occurred ${minText} after entry while the position was open.`;
    case "post_exit":
      return `${impactLabel} ${ev.name} (${ev.timeLabel}) occurred ${minText} after exit (nearby session context; outside entry window).`;
  }
}

function buildWindowLabel(relation: MacroRelation, deltaMinutes: number): string {
  switch (relation) {
    case "close_pre_entry":
      return deltaMinutes === 0 ? "At entry (0m)" : `${deltaMinutes}m before entry`;
    case "pre_entry":
      return `${deltaMinutes}m before entry`;
    case "during_trade":
      return `During trade (+${deltaMinutes}m)`;
    case "post_exit":
      return `${deltaMinutes}m after exit`;
  }
}

const RELATION_PRIORITY: Record<MacroRelation, number> = {
  during_trade: 0,
  close_pre_entry: 1,
  pre_entry: 2,
  post_exit: 3,
};

/**
 * Associate stored macro calendar events with a specific trade using exact
 * America/New_York entry & exit timestamps, instrument currency relevance,
 * and configurable pre-entry / during-trade / post-exit windows.
 *
 * Returns `undefined` when no relevant event falls inside the configured
 * windows (never fabricates an artificial news association).
 */
export function matchMacroEventsToTrade(params: {
  date: string;
  entryTime?: string | null;
  exitTime?: string | null;
  instrument?: string | null;
  events: MacroCalendarEvent[];
  config?: Partial<MacroWindowConfig>;
  now?: number;
}): TradeMacroContext | undefined {
  const { date, entryTime, exitTime, instrument, events } = params;
  if (!date || !Array.isArray(events) || events.length === 0) return undefined;

  const entryMin = parseNyTimeToMinutes(entryTime);
  if (entryMin === null) return undefined;

  const parsedExit = parseNyTimeToMinutes(exitTime);
  const exitMin = parsedExit !== null && parsedExit >= entryMin ? parsedExit : null;

  const cfg: MacroWindowConfig = {
    ...DEFAULT_MACRO_WINDOW_CONFIG,
    ...(params.config ?? {}),
  };

  const relevantCurrencies = inferRelevantCurrencies(instrument);
  const currencySet = new Set(relevantCurrencies);

  const associations: TradeMacroAssociation[] = [];

  for (const ev of events) {
    if (ev.date !== date) continue;
    if (!currencySet.has(ev.currency.toUpperCase())) continue;

    const evMin = parseNyTimeToMinutes(ev.time);
    if (evMin === null) continue;

    let relation: MacroRelation | null = null;
    let deltaMinutes = 0;

    if (exitMin !== null && evMin > entryMin && evMin <= exitMin) {
      relation = "during_trade";
      deltaMinutes = evMin - entryMin;
    } else if (evMin <= entryMin) {
      const diff = entryMin - evMin;
      if (diff <= cfg.closePreEntryMin) {
        relation = "close_pre_entry";
        deltaMinutes = diff;
      } else if (diff <= cfg.preEntryMin) {
        relation = "pre_entry";
        deltaMinutes = diff;
      }
    } else if (exitMin !== null && evMin > exitMin) {
      const diff = evMin - exitMin;
      if (diff <= cfg.postExitMin) {
        relation = "post_exit";
        deltaMinutes = diff;
      }
    }

    if (!relation) continue;

    const eventFamily = ev.eventFamily ?? classifyMacroEventFamily(ev.name);
    associations.push({
      eventId: ev.id,
      name: ev.name,
      currency: ev.currency.toUpperCase(),
      impact: ev.impact,
      eventFamily,
      date: ev.date,
      time: ev.time,
      timeLabel: ev.timeLabel,
      ...(ev.actual ? { actual: ev.actual } : {}),
      ...(ev.forecast ? { forecast: ev.forecast } : {}),
      ...(ev.previous ? { previous: ev.previous } : {}),
      relation,
      deltaMinutes,
      windowLabel: buildWindowLabel(relation, deltaMinutes),
      contextNote: buildMacroContextNote(ev, relation, deltaMinutes),
    });
  }

  if (associations.length === 0) return undefined;

  associations.sort((a, b) => {
    const relDiff = RELATION_PRIORITY[a.relation] - RELATION_PRIORITY[b.relation];
    if (relDiff !== 0) return relDiff;
    const impDiff = (a.impact === "High" ? 0 : 1) - (b.impact === "High" ? 0 : 1);
    if (impDiff !== 0) return impDiff;
    return a.deltaMinutes - b.deltaMinutes;
  });

  const tradeWindowEvents = associations.filter((a) => a.relation !== "post_exit");
  const primary = associations[0]!;

  return {
    evaluatedAt: params.now ?? Date.now(),
    timezone: "America/New_York",
    instrument: (instrument ?? "").trim() || "USD",
    relevantCurrencies,
    primaryRelation: primary.relation,
    hasTradeWindowNews: tradeWindowEvents.length > 0,
    events: associations,
    summaryNote: primary.contextNote,
  };
}

/** Helper for getting a day's relevant macro events, strictly deduplicated by id and canonical key, sorted by impact then time. */
export function getMacroEventsForDate(
  events: MacroCalendarEvent[],
  date: string,
  instrument?: string | null,
  includeMedium = true,
): MacroCalendarEvent[] {
  const currencySet = new Set(inferRelevantCurrencies(instrument));
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const deduped: MacroCalendarEvent[] = [];

  for (const ev of events) {
    if (!ev || ev.date !== date) continue;
    if (!currencySet.has(ev.currency.toUpperCase())) continue;
    if (!includeMedium && ev.impact !== "High") continue;

    const key = canonicalEventKey(ev);
    if ((ev.id && seenIds.has(ev.id)) || seenKeys.has(key)) continue;
    if (ev.id) seenIds.add(ev.id);
    seenKeys.add(key);
    deduped.push(ev);
  }

  return deduped.sort(
    (a, b) =>
      (a.impact === "High" ? 0 : 1) - (b.impact === "High" ? 0 : 1) ||
      a.time.localeCompare(b.time) ||
      a.name.localeCompare(b.name),
  );
}

export interface MacroTimeGroup {
  time: string;
  timeLabel: string;
  impact: MacroImpact;
  events: MacroCalendarEvent[];
}

/** Groups deduplicated macro events that share the same release time into compact batches. */
export function groupMacroEventsByTime(events: MacroCalendarEvent[]): MacroTimeGroup[] {
  const byTime = new Map<string, MacroCalendarEvent[]>();
  for (const ev of events) {
    const key = ev.time || "all-day";
    const list = byTime.get(key) ?? [];
    list.push(ev);
    byTime.set(key, list);
  }
  return [...byTime.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([time, list]) => ({
      time,
      timeLabel: list[0]?.timeLabel || (time === "all-day" ? "All day" : `${time} NY`),
      impact: list.some((e) => e.impact === "High") ? "High" : "Medium",
      events: list,
    }));
}
