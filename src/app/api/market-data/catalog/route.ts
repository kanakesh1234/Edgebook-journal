import { NextResponse } from "next/server";
import { clientKey, rateLimited, sessionEmail } from "@/lib/server/auth";
import { getLseApiKey } from "@/lib/server/lse-key";

/* ------------------------------------------------------------------ */
/*  LSE catalog proxy — discover available symbols                     */
/* ------------------------------------------------------------------ */

const LSE_BASE = "https://api.londonstrategicedge.com/vault";

let cachedSymbols: string[] | null = null;
let cachedEarliestDates: Record<string, string> = {};
let cachedAt = 0;
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

function extractIsoDatePrefix(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(val.trim());
  return match ? match[1] : null;
}

export async function GET(request: Request) {
  const me = sessionEmail(request);
  if (!me) return NextResponse.json({ error: "not_logged_in", symbols: [] }, { status: 401 });
  if (rateLimited(`market-catalog:${clientKey(request, me)}`, 30, 60_000)) {
    return NextResponse.json({ error: "rate_limited", symbols: [] }, { status: 429 });
  }

  const apiKey = getLseApiKey();
  if (!apiKey) {
    return NextResponse.json(
      { error: "LSE_API_KEY not configured", symbols: [] },
      { status: 503 },
    );
  }

  if (cachedSymbols && Date.now() - cachedAt < CACHE_TTL_MS) {
    return NextResponse.json({
      symbols: cachedSymbols,
      ...(Object.keys(cachedEarliestDates).length > 0 ? { earliestDates: cachedEarliestDates } : {}),
    });
  }

  try {
    const res = await fetch(`${LSE_BASE}/catalog`, {
      headers: { "x-api-key": apiKey },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `LSE catalog error (${res.status})`, symbols: [] },
        { status: 502 },
      );
    }

    const raw = await res.json();

const TRADABLE_DATASETS = new Set([
  "fx",
  "crypto",
  "commodity",
  "futures",
  "index",
  "volatility",
  "stocks",
  "etf",
]);

    let symbols: string[] = [];
    const earliestDates: Record<string, string> = {};
    if (Array.isArray(raw)) {
      const seen = new Set<string>();
      for (const item of raw as Array<string | Record<string, unknown>>) {
        if (
          typeof item !== "string" &&
          typeof item.dataset === "string" &&
          !TRADABLE_DATASETS.has(item.dataset.toLowerCase())
        ) {
          continue;
        }
        const rawSym = typeof item === "string" ? item : item.symbol || item.ticker;
        const sym = typeof rawSym === "string" ? rawSym.trim() : "";
        if (!sym) continue;
        const key = sym.toUpperCase();
        if (typeof item !== "string") {
          const minCandidate =
            extractIsoDatePrefix(item.earliestDate) ??
            extractIsoDatePrefix(item.earliest_date) ??
            extractIsoDatePrefix(item.minDate) ??
            extractIsoDatePrefix(item.min_date) ??
            extractIsoDatePrefix(item.startDate) ??
            extractIsoDatePrefix(item.start_date) ??
            extractIsoDatePrefix(item.start) ??
            extractIsoDatePrefix(item.from);
          if (minCandidate && (!earliestDates[key] || minCandidate < earliestDates[key])) {
            earliestDates[key] = minCandidate;
          }
        }
        if (seen.has(key)) continue;
        seen.add(key);
        symbols.push(sym);
      }
    } else if (raw.symbols && Array.isArray(raw.symbols)) {
      symbols = raw.symbols;
    } else if (raw.data && Array.isArray(raw.data)) {
      symbols = raw.data
        .map((item: string | { symbol?: string }) => (typeof item === "string" ? item : item.symbol || ""))
        .filter(Boolean);
    }

    cachedSymbols = symbols;
    cachedEarliestDates = earliestDates;
    cachedAt = Date.now();

    return NextResponse.json({
      symbols,
      ...(Object.keys(cachedEarliestDates).length > 0 ? { earliestDates: cachedEarliestDates } : {}),
    });
  } catch {
    return NextResponse.json(
      { error: "Failed to fetch catalog from market data provider.", symbols: [] },
      { status: 502 },
    );
  }
}
