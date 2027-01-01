import { NextResponse } from "next/server";
import { clientKey, rateLimited, sessionEmail } from "@/lib/server/auth";
import { getCircuitBreaker, CircuitOpenError } from "@/lib/server/circuit-breaker";
import { fetchWithTimeout } from "@/lib/server/fetch-timeout";
import { logWarn, serverTimingHeader } from "@/lib/server/logger";
import { getLseApiKey } from "@/lib/server/lse-key";
import { tooManyRequestsResponse } from "@/lib/server/validate";

/* ------------------------------------------------------------------ */
/*  LSE catalog proxy — discover available symbols                     */
/* ------------------------------------------------------------------ */

const LSE_BASE = "https://api.londonstrategicedge.com/vault";
const catalogBreaker = getCircuitBreaker("lse-catalog", {
  failureThreshold: 4,
  cooldownMs: 30_000,
});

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
  const started = performance.now();
  const me = sessionEmail(request);
  if (!me) return NextResponse.json({ error: "not_logged_in", symbols: [] }, { status: 401 });
  if (rateLimited(`market-catalog:${clientKey(request, me)}`, 30, 60_000)) {
    return tooManyRequestsResponse(30);
  }

  const apiKey = getLseApiKey();
  if (!apiKey) {
    return NextResponse.json(
      { error: "LSE_API_KEY not configured", symbols: [] },
      { status: 503 },
    );
  }

  if (cachedSymbols && Date.now() - cachedAt < CACHE_TTL_MS) {
    return NextResponse.json(
      {
        symbols: cachedSymbols,
        ...(Object.keys(cachedEarliestDates).length > 0 ? { earliestDates: cachedEarliestDates } : {}),
      },
      { headers: { "Server-Timing": serverTimingHeader({ cache: performance.now() - started }) } },
    );
  }

  try {
    const res = await catalogBreaker.exec(() =>
      fetchWithTimeout(
        `${LSE_BASE}/catalog`,
        {
          headers: { "x-api-key": apiKey },
          cache: "no-store",
        },
        10_000,
      ),
    );

    if (!res.ok) {
      logWarn("lse_catalog_upstream_error", { status: res.status });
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

    return NextResponse.json(
      {
        symbols,
        ...(Object.keys(cachedEarliestDates).length > 0 ? { earliestDates: cachedEarliestDates } : {}),
      },
      { headers: { "Server-Timing": serverTimingHeader({ upstream: performance.now() - started }) } },
    );
  } catch (err) {
    if (err instanceof CircuitOpenError) {
      logWarn("lse_catalog_circuit_open", { retryAfterMs: err.retryAfterMs });
      return NextResponse.json(
        { error: "Market data provider temporarily unavailable.", symbols: [] },
        { status: 503, headers: { "Retry-After": String(Math.ceil(err.retryAfterMs / 1000)) } },
      );
    }
    logWarn("lse_catalog_fetch_failed", { reason: err instanceof Error ? err.name : "unknown" });
    return NextResponse.json(
      { error: "Failed to fetch catalog from market data provider.", symbols: [] },
      { status: 502 },
    );
  }
}
