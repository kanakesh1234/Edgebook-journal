import { PROP_FIRM_DETAILS } from "@/lib/prop-firm-details";
import type { FirmReviewRecord, ReviewSourceLink } from "./types";

/**
 * Official domain mapping for Trustpilot review pages.
 * We NEVER scrape Trustpilot or affiliate review sites where banned by ToS.
 * Ratings are populated ONLY when an official API key (e.g. TRUSTPILOT_API_KEY)
 * returns verified data; otherwise `rating`, `reviewCount`, and `payoutComplaints`
 * remain `null` and official links are shown instead.
 */
function resolveTrustpilotDomain(firmId: string): string | null {
  const details = PROP_FIRM_DETAILS[firmId];
  if (!details?.website) return null;
  return details.website
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/\/.*$/, "")
    .trim() || null;
}

export function buildOfficialReviewLinks(firmId: string): ReviewSourceLink[] {
  const details = PROP_FIRM_DETAILS[firmId];
  const links: ReviewSourceLink[] = [];
  const domain = resolveTrustpilotDomain(firmId);

  if (domain) {
    links.push({
      name: "Trustpilot",
      url: `https://www.trustpilot.com/review/${encodeURIComponent(domain)}`,
      kind: "trustpilot",
    });
  }

  if (details?.sources?.[0]) {
    links.push({
      name: "Official Rules",
      url: details.sources[0],
      kind: "official_rules",
    });
  }

  if (details?.name) {
    links.push({
      name: "Payout Reports",
      url: `https://www.reddit.com/search/?q=${encodeURIComponent(`${details.name} payout`)}`,
      kind: "community",
    });
  }

  return links;
}

export function buildDefaultReviewRecord(firmId: string): FirmReviewRecord {
  return {
    firmId,
    rating: null,
    reviewCount: null,
    payoutComplaints: null,
    fetchedAt: null,
    source: "link_only",
    status: "link_only",
    note: "Official links only (no ToS-violating scraping)",
    links: buildOfficialReviewLinks(firmId),
  };
}

/**
 * Compute a 0-100 Trust Score strictly from verified official API review metrics.
 * Returns `null` when no verified rating is available — never invents a number.
 *
 * Formula (when rated):
 *   base = ((rating - 1) / 4) * 100
 *   confidence = reviewCount / (reviewCount + 100)
 *   shrunk = confidence * base + (1 - confidence) * 65
 *   complaintPenalty = min(25, (payoutComplaints / max(reviewCount, 50)) * 400)
 *   trustScore = clamp(round(shrunk - complaintPenalty), 0, 100)
 */
export function computeTrustScore(review: FirmReviewRecord | null | undefined): number | null {
  if (!review || review.rating == null || !Number.isFinite(review.rating)) {
    return null;
  }
  const clampedRating = Math.max(1, Math.min(5, review.rating));
  const base = ((clampedRating - 1) / 4) * 100;
  const count = review.reviewCount != null && review.reviewCount > 0 ? review.reviewCount : 0;
  const confidence = count / (count + 100);
  const shrunk = confidence * base + (1 - confidence) * 65;

  let penalty = 0;
  if (review.payoutComplaints != null && review.payoutComplaints > 0) {
    const denom = Math.max(count, 50);
    penalty = Math.min(25, (review.payoutComplaints / denom) * 400);
  }

  return Math.max(0, Math.min(100, Math.round(shrunk - penalty)));
}

/**
 * Server-safe refresh for a single firm's reviews using ONLY official APIs.
 * - If `TRUSTPILOT_API_KEY` is configured, queries Trustpilot's official Business Unit API.
 * - On failure, preserves previous verified data and its original `fetchedAt` timestamp.
 * - When no official API credentials are configured, returns a clean `link_only` record
 *   with `null` metrics (never scrapes banned pages, never invents numbers).
 */
export async function fetchAllowedFirmReview(
  firmId: string,
  previous?: FirmReviewRecord | null,
): Promise<{ record: FirmReviewRecord; failed: boolean }> {
  const links = buildOfficialReviewLinks(firmId);
  const domain = resolveTrustpilotDomain(firmId);
  const apiKey = typeof process !== "undefined" ? process.env.TRUSTPILOT_API_KEY?.trim() : "";

  if (!apiKey || !domain) {
    // Keep previously verified API data if any existed; otherwise return link-only with null metrics
    if (previous && previous.source === "trustpilot_api" && previous.rating != null) {
      return {
        record: { ...previous, links },
        failed: false,
      };
    }
    return {
      record: {
        firmId,
        rating: null,
        reviewCount: null,
        payoutComplaints: null,
        fetchedAt: previous?.fetchedAt ?? null,
        source: "link_only",
        status: "link_only",
        note: "Trustpilot API key not set — showing official links only",
        links,
      },
      failed: false,
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const url = `https://api.trustpilot.com/v1/business-units/find?name=${encodeURIComponent(domain)}&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);

    if (!res.ok) {
      throw new Error(`Trustpilot API HTTP ${res.status}`);
    }

    const data = (await res.json()) as {
      score?: { trustScore?: number; stars?: number };
      numberOfReviews?: { total?: number; oneStar?: number };
    };

    const rating =
      typeof data?.score?.trustScore === "number" && Number.isFinite(data.score.trustScore)
        ? Number(data.score.trustScore.toFixed(2))
        : typeof data?.score?.stars === "number" && Number.isFinite(data.score.stars)
          ? Number(data.score.stars.toFixed(2))
          : null;
    const reviewCount =
      typeof data?.numberOfReviews?.total === "number" && Number.isFinite(data.numberOfReviews.total)
        ? Math.max(0, Math.round(data.numberOfReviews.total))
        : null;
    // Trustpilot API does not separate "payout complaints" directly; store null rather than inventing
    const payoutComplaints = null;

    return {
      record: {
        firmId,
        rating,
        reviewCount,
        payoutComplaints,
        fetchedAt: new Date().toISOString(),
        source: rating != null ? "trustpilot_api" : "link_only",
        status: rating != null ? "ok" : "link_only",
        note: rating != null ? "Verified via Trustpilot Official API" : "No Trustpilot Business Unit rating found",
        links,
      },
      failed: false,
    };
  } catch (err) {
    // Preserve previous data & original fetchedAt date on fetch failure
    const msg = err instanceof Error ? err.message : "Review API fetch failed";
    if (previous) {
      return {
        record: {
          ...previous,
          links,
          status: "error",
          note: `Fetch failed (${msg}) — keeping data from ${previous.fetchedAt ?? "prior sync"}`,
        },
        failed: true,
      };
    }
    return {
      record: {
        firmId,
        rating: null,
        reviewCount: null,
        payoutComplaints: null,
        fetchedAt: null,
        source: "link_only",
        status: "error",
        note: `Fetch failed (${msg}) — official links shown`,
        links,
      },
      failed: true,
    };
  }
}
