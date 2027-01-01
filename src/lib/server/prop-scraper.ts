/* SERVER-ONLY module — import exclusively from route handlers (src/app/api/**). */

import crypto from "node:crypto";
import {
  inferPlanTrack,
  PROP_FIRMS,
  presetsForFirm,
  type PropFirmMeta,
  type PropPreset,
  type PropPresetOverride,
} from "../prop-presets";
import type {
  FirmLiveSyncInfo,
  PropRefreshState,
  StageConsistencyLive,
} from "../prop-refresh";
import { computeNextRefreshAt } from "../prop-refresh";
import { getOpenRouterConfig } from "../services/ai";
import type { ConsistencyBasis, DrawdownMode, TrailingBasis } from "../types";
import type { PropPayoutPolicy } from "../backtesting/types";

const FETCH_TIMEOUT_MS = 6_500;
const AI_TIMEOUT_MS = 14_000;
const MAX_SOURCES_PER_FIRM = 8;
const MAX_DISCOVERED_LINKS = 4;
const MAX_TEXT_PER_PAGE = 18_000;
const MAX_TEXT_PER_FIRM = 36_000;
const FIRM_CONCURRENCY = 5;

const BOT_GATE_PATTERNS = [
  /cf-challenge/i,
  /challenge-platform/i,
  /turnstile/i,
  /g-recaptcha/i,
  /hcaptcha/i,
  /verify you are human/i,
  /attention required!\s*\|\s*cloudflare/i,
  /<title>\s*just a moment\.\.\.\s*<\/title>/i,
];

const PLAN_LINK_HINT_RE =
  /(rule|consisten|eval|combine|challenge|funded|xfa|payout|plan|program|objective|step|instant|direct|flex|rapid|growth|select|standard|advanced|pro|alpha|scale|pricing|faq)/i;

const SKIP_LINK_RE =
  /(\/login|\/signin|\/sign-up|\/register|\/cart|\/checkout|\/privacy|\/terms|\/cookie|mailto:|tel:|javascript:|\.(png|jpe?g|gif|svg|webp|pdf|mp4|css|js|ico|woff2?)(?:\?|$))/i;

const ENTITY_MAP: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&ndash;": "-",
  "&mdash;": "-",
  "&bull;": "•",
};

function decodeEntities(s: string): string {
  return s
    .replace(/&(?:amp|lt|gt|quot|apos|nbsp|ndash|mdash|bull|#39);/gi, (m) => ENTITY_MAP[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const n = Number.parseInt(hex, 16);
      return Number.isFinite(n) && n >= 32 && n <= 126 ? String.fromCharCode(n) : " ";
    });
}

function extractEmbeddedNextDataText(html: string): string {
  const chunks: string[] = [];
  const nextDataRe = /<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i;
  const m = nextDataRe.exec(html);
  if (m && m[1]) {
    try {
      const parsed = JSON.parse(m[1]) as unknown;
      const strings: string[] = [];
      const walk = (node: unknown) => {
        if (strings.length > 400) return;
        if (typeof node === "string") {
          const clean = node.replace(/<[^>]+>/g, " ").trim();
          if (clean.length >= 3 && clean.length <= 400) strings.push(clean);
        } else if (typeof node === "number") {
          strings.push(String(node));
        } else if (Array.isArray(node)) {
          for (const item of node) walk(item);
        } else if (node && typeof node === "object") {
          for (const val of Object.values(node)) walk(val);
        }
      };
      walk(parsed);
      if (strings.length > 0) chunks.push(strings.join(" "));
    } catch {
      // ignore invalid __NEXT_DATA__ JSON
    }
  }
  return chunks.join("\n").trim();
}

/**
 * Convert HTML from an official prop-firm page into structured plain text,
 * preserving table columns (` | `) and headings/lists (`\n`).
 */
export function htmlToReadableText(html: string): string {
  if (!html) return "";
  const embedded = extractEmbeddedNextDataText(html);
  const cleaned = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|section|article|header|footer|dd|dt|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const decoded = decodeEntities(cleaned)
    .replace(/Copyright\s+\d{4}\.\s*Intercom Inc\.[\s\S]*?limitations under the License\./gi, " ")
    .replace(/[ \t\r]+/g, " ")
    .replace(/\n+\s*\|/g, " | ")
    .replace(/ *\| */g, " | ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (embedded && decoded.length < 400) {
    return `${decoded}\n\n${embedded}`.trim();
  }
  return decoded;
}

function normalizeUrlNoHash(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

function rootDomain(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  if (parts.length <= 2) return parts.join(".");
  return parts.slice(-2).join(".");
}

function allowedHostsForFirm(firm: PropFirmMeta): Set<string> {
  const hosts = new Set<string>();
  const addHost = (rawUrl: string) => {
    try {
      const full = rawUrl.startsWith("http") ? rawUrl : `https://${rawUrl}`;
      const h = new URL(full).hostname.toLowerCase();
      hosts.add(h);
      hosts.add(rootDomain(h));
    } catch {
      // ignore invalid URL
    }
  };
  if (firm.website) addHost(firm.website);
  for (const s of firm.sources) addHost(s);
  return hosts;
}

function isAllowedOfficialUrl(urlStr: string, allowed: Set<string>): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    const h = u.hostname.toLowerCase();
    return allowed.has(h) || allowed.has(rootDomain(h));
  } catch {
    return false;
  }
}

/**
 * Extract official internal rule/plan links from HTML for new-plan discovery.
 */
export function extractOfficialPlanLinks(
  html: string,
  baseUrl: string,
  allowedHosts: Set<string>,
  alreadySeen: Set<string>,
): string[] {
  const found: string[] = [];
  const hrefRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRe.exec(html)) !== null) {
    const rawHref = match[1]?.trim();
    if (!rawHref || SKIP_LINK_RE.test(rawHref)) continue;
    let resolved: string | null = null;
    try {
      resolved = normalizeUrlNoHash(new URL(rawHref, baseUrl).toString());
    } catch {
      resolved = null;
    }
    if (!resolved || alreadySeen.has(resolved) || !isAllowedOfficialUrl(resolved, allowedHosts)) {
      continue;
    }
    const anchorText = match[2].replace(/<[^>]+>/g, " ").trim();
    if (PLAN_LINK_HINT_RE.test(resolved) || PLAN_LINK_HINT_RE.test(anchorText)) {
      alreadySeen.add(resolved);
      found.push(resolved);
      if (found.length >= MAX_DISCOVERED_LINKS) break;
    }
  }
  return found;
}

export interface FetchedPageResult {
  url: string;
  ok: boolean;
  blocked: boolean;
  status?: number;
  text: string;
  html: string;
}

async function fetchOfficialPage(url: string): Promise<FetchedPageResult> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });

    if (res.status === 403 || res.status === 429) {
      return { url, ok: false, blocked: true, status: res.status, text: "", html: "" };
    }
    if (!res.ok) {
      return { url, ok: false, blocked: false, status: res.status, text: "", html: "" };
    }
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("html") && !contentType.includes("text") && !contentType.includes("json")) {
      return { url, ok: false, blocked: false, status: res.status, text: "", html: "" };
    }

    const html = await res.text();
    if (BOT_GATE_PATTERNS.some((re) => re.test(html))) {
      return { url, ok: false, blocked: true, status: res.status, text: "", html: "" };
    }

    const text = htmlToReadableText(html).slice(0, MAX_TEXT_PER_PAGE);
    return { url, ok: text.length > 40, blocked: false, status: res.status, text, html };
  } catch {
    return { url, ok: false, blocked: false, text: "", html: "" };
  }
}

function emptyStageConsistency(): StageConsistencyLive {
  return {
    hasConsistency: null,
    limitPct: null,
    basis: null,
    exactIsOver: false,
    notes: null,
  };
}

/**
 * Deterministic extraction of evaluation & funded consistency rules from official page text.
 * Runs both as a fallback when no AI key is present and as a cross-check.
 */
export function extractConsistencySignalsFromText(
  text: string,
  _firmId: string,
  existingPresets: PropPreset[],
): {
  evaluation: StageConsistencyLive;
  funded: StageConsistencyLive;
} {
  const evaluation = emptyStageConsistency();
  const funded = emptyStageConsistency();

  if (!text) return { evaluation, funded };

  const evalHints = /(eval|evaluation|combine|challenge|phase\s*1|phase\s*2|step\s*1|step\s*2|qualification|pass)/i;
  const fundedHints = /(funded|xfa|express\s*funded|sim\s*funded|live\s*funded|pro\s*account|master|payout|withdrawal)/i;

  const parseLine = (line: string): Partial<StageConsistencyLive> | null => {
    const noRule =
      /\b(no\s+consistency(?:\s+rule)?|without\s+(?:a\s+)?consistency(?:\s+rule)?|consistency(?:\s+rule)?\s*[:\-]?\s*(?:none|n\/a|off|removed|0%))\b/i.test(
        line,
      );
    if (noRule) {
      return {
        hasConsistency: false,
        limitPct: null,
        basis: null,
        exactIsOver: false,
        notes: line.slice(0, 140),
      };
    }

    const pctMatch =
      /(?:consistency(?:\s+rule|\s+score|\s+target|\s+limit|\s+requirement)?[^\d%\n]{0,35}(\d{1,2})\s*%)|(?:(\d{1,2})\s*%\s*consistency)/i.exec(
        line,
      );
    if (!pctMatch) return null;
    const pct = Number(pctMatch[1] ?? pctMatch[2]);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) return null;

    const exactIsOver = /(or\s+more|>=|reach\s+or\s+exceed|exact(?:ly)?\s+\d+%\s+is\s+over)/i.test(line);
    const basis: ConsistencyBasis = /profit\s+target/i.test(line)
      ? "profit_target"
      : /payout|withdrawal|cycle/i.test(line)
        ? "since_last_payout"
        : "total_profit";

    return {
      hasConsistency: true,
      limitPct: pct,
      basis,
      exactIsOver,
      notes: line.slice(0, 140),
    };
  };

  // Track current source header context (`=== SOURCE: <url> ===`) so lines without stage keywords
  // still inherit evaluation vs funded context from the official article URL.
  let sourceStage: "eval" | "funded" | null = null;
  for (const rawLine of text.split(/\n+/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("=== SOURCE:")) {
      const hasEvalUrl = evalHints.test(line);
      const hasFundedUrl = fundedHints.test(line);
      sourceStage = hasEvalUrl && !hasFundedUrl ? "eval" : hasFundedUrl && !hasEvalUrl ? "funded" : null;
      continue;
    }
    if (!/consisten/i.test(line)) continue;
    const parsed = parseLine(line);
    if (!parsed) continue;
    const isEval = evalHints.test(line);
    const isFunded = fundedHints.test(line);

    if ((isEval && !isFunded) || (!isEval && !isFunded && sourceStage === "eval")) {
      if (evaluation.hasConsistency === null) Object.assign(evaluation, parsed);
    } else if ((isFunded && !isEval) || (!isEval && !isFunded && sourceStage === "funded")) {
      if (funded.hasConsistency === null) Object.assign(funded, parsed);
    } else if (!isEval && !isFunded) {
      const hasEvalPresets = existingPresets.some((p) => p.accountKind === "evaluation");
      const hasFundedPresets = existingPresets.some((p) => p.accountKind === "funded");
      if (hasEvalPresets && evaluation.hasConsistency === null) {
        Object.assign(evaluation, parsed);
      } else if (hasFundedPresets && funded.hasConsistency === null) {
        Object.assign(funded, parsed);
      }
    }
  }

  return { evaluation, funded };
}

interface RawAiFirmExtraction {
  evaluationConsistency?: Partial<StageConsistencyLive>;
  fundedConsistency?: Partial<StageConsistencyLive>;
  presetUpdates?: Array<{
    presetId?: string;
    changes?: Record<string, unknown>;
    evidence?: string;
  }>;
  newPlans?: Array<{
    planName?: string;
    phase?: string;
    accountKind?: string;
    sizeLabel?: string;
    startingBalance?: number;
    profitTarget?: number | null;
    maxLoss?: number;
    drawdownMode?: string;
    trailingBasis?: string | null;
    lockLevelDelta?: number | null;
    dailyLossLimit?: number | null;
    dailyLossMode?: string;
    dailyLossOptional?: boolean;
    consistencyLimitPct?: number | null;
    consistencyScope?: string | null;
    consistencyBasis?: string | null;
    consistencyExactIsOver?: boolean;
    minTradingDays?: number | null;
    minDayProfit?: number | null;
    maxContracts?: string | null;
    listPrice?: number | null;
    billingModel?: string | null;
    activationFee?: number | null;
    resetFee?: number | null;
    evidence?: string;
  }>;
  payoutUpdates?: Array<{
    targetKey: string;
    changes: Partial<PropPayoutPolicy>;
    evidence?: string;
  }>;
  firmNotes?: string[];
}

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function numberMentionedInText(text: string, n: number): boolean {
  if (!Number.isFinite(n)) return false;
  const plain = String(Math.round(n));
  const formatted = Math.round(n).toLocaleString("en-US");
  const kForm = n >= 1000 && n % 1000 === 0 ? `${n / 1000}k` : null;
  const lower = text.toLowerCase();
  return (
    lower.includes(plain.toLowerCase()) ||
    lower.includes(formatted.toLowerCase()) ||
    (kForm ? lower.includes(kForm) : false)
  );
}

function sanitizeStageConsistency(
  raw: Partial<StageConsistencyLive> | undefined,
): StageConsistencyLive | null {
  if (!raw || typeof raw.hasConsistency !== "boolean") return null;
  const pct =
    raw.hasConsistency && typeof raw.limitPct === "number" && raw.limitPct > 0 && raw.limitPct <= 100
      ? Math.round(raw.limitPct * 10) / 10
      : null;
  const basis: ConsistencyBasis | null =
    raw.basis === "total_profit" || raw.basis === "profit_target" || raw.basis === "since_last_payout"
      ? raw.basis
      : pct != null
        ? "total_profit"
        : null;
  return {
    hasConsistency: raw.hasConsistency,
    limitPct: raw.hasConsistency ? pct : null,
    basis: raw.hasConsistency ? basis : null,
    exactIsOver: Boolean(raw.exactIsOver),
    notes: typeof raw.notes === "string" && raw.notes.trim() ? raw.notes.trim().slice(0, 180) : null,
  };
}

function validatePresetChanges(
  raw: Record<string, unknown> | undefined,
  existing: PropPreset,
  corpus: string,
): { patch: PropPresetOverride; summary: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const patch: PropPresetOverride = {};
  const summary: string[] = [];

  const checkPositiveNum = (
    key: "profitTarget" | "maxLoss" | "dailyLossLimit" | "listPrice" | "activationFee" | "resetFee" | "minDayProfit",
    min = 1,
    max = 5_000_000,
  ) => {
    const val = raw[key];
    if (val === undefined) return;
    if (val === null && key !== "maxLoss") {
      if (existing[key] !== null) {
        (patch as Record<string, unknown>)[key] = null;
        summary.push(`${key}: removed`);
      }
      return;
    }
    if (typeof val === "number" && Number.isFinite(val) && val >= min && val <= max) {
      if (val !== existing[key] && numberMentionedInText(corpus, val)) {
        (patch as Record<string, unknown>)[key] = val;
        summary.push(`${key}: ${existing[key] ?? "none"} -> ${val}`);
      }
    }
  };

  checkPositiveNum("profitTarget");
  checkPositiveNum("maxLoss", 5);
  checkPositiveNum("dailyLossLimit");
  checkPositiveNum("listPrice");
  checkPositiveNum("activationFee", 0);
  checkPositiveNum("resetFee");
  checkPositiveNum("minDayProfit");

  if (raw.consistencyLimitPct !== undefined) {
    if (raw.consistencyLimitPct === null) {
      if (existing.consistencyLimitPct !== null) {
        patch.consistencyLimitPct = null;
        patch.consistencyScope = null;
        patch.consistencyBasis = null;
        summary.push("consistencyLimitPct: removed");
      }
    } else if (
      typeof raw.consistencyLimitPct === "number" &&
      raw.consistencyLimitPct > 0 &&
      raw.consistencyLimitPct <= 100 &&
      raw.consistencyLimitPct !== existing.consistencyLimitPct &&
      numberMentionedInText(corpus, raw.consistencyLimitPct)
    ) {
      patch.consistencyLimitPct = raw.consistencyLimitPct;
      patch.consistencyScope =
        raw.consistencyScope === "pass" || raw.consistencyScope === "payout"
          ? raw.consistencyScope
          : existing.accountKind === "funded"
            ? "payout"
            : "pass";
      summary.push(`consistencyLimitPct: ${existing.consistencyLimitPct ?? "none"} -> ${raw.consistencyLimitPct}%`);
    }
  }

  if (typeof raw.minTradingDays === "number" && Number.isInteger(raw.minTradingDays) && raw.minTradingDays >= 0 && raw.minTradingDays <= 60) {
    if (raw.minTradingDays !== existing.minTradingDays && numberMentionedInText(corpus, raw.minTradingDays)) {
      patch.minTradingDays = raw.minTradingDays;
      summary.push(`minTradingDays: ${existing.minTradingDays ?? "none"} -> ${raw.minTradingDays}`);
    }
  }

  if (raw.drawdownMode === "static" || raw.drawdownMode === "dynamic") {
    if (raw.drawdownMode !== existing.drawdownMode) {
      patch.drawdownMode = raw.drawdownMode as DrawdownMode;
      summary.push(`drawdownMode: ${existing.drawdownMode} -> ${raw.drawdownMode}`);
    }
  }

  if (raw.trailingBasis === "eod" || raw.trailingBasis === "live") {
    if (raw.trailingBasis !== existing.trailingBasis) {
      patch.trailingBasis = raw.trailingBasis as TrailingBasis;
      summary.push(`trailingBasis: ${existing.trailingBasis ?? "none"} -> ${raw.trailingBasis}`);
    }
  }

  if (raw.dailyLossMode === "soft" || raw.dailyLossMode === "hard") {
    if (raw.dailyLossMode !== existing.dailyLossMode) {
      patch.dailyLossMode = raw.dailyLossMode;
      summary.push(`dailyLossMode: ${existing.dailyLossMode} -> ${raw.dailyLossMode}`);
    }
  }

  if (typeof raw.maxContracts === "string" && raw.maxContracts.trim() && raw.maxContracts.trim().length <= 40) {
    const clean = raw.maxContracts.trim();
    if (clean !== existing.maxContracts) {
      patch.maxContracts = clean;
      summary.push(`maxContracts: ${existing.maxContracts ?? "none"} -> ${clean}`);
    }
  }

  return summary.length > 0 ? { patch, summary } : null;
}

function validateNewPlan(
  raw: NonNullable<RawAiFirmExtraction["newPlans"]>[number],
  firm: PropFirmMeta,
  existingPresets: PropPreset[],
  todayYmd: string,
  corpus: string,
): PropPreset | null {
  const planName = typeof raw.planName === "string" ? raw.planName.trim() : "";
  const startingBalance = typeof raw.startingBalance === "number" ? raw.startingBalance : NaN;
  const maxLoss = typeof raw.maxLoss === "number" ? raw.maxLoss : NaN;
  const accountKind = raw.accountKind === "funded" ? "funded" : raw.accountKind === "evaluation" ? "evaluation" : null;
  if (!planName || planName.length > 80 || !accountKind) return null;
  if (!Number.isFinite(startingBalance) || startingBalance < 100 || startingBalance > 5_000_000) return null;
  if (!Number.isFinite(maxLoss) || maxLoss <= 0 || maxLoss >= startingBalance) return null;
  if (!numberMentionedInText(corpus, startingBalance) || !numberMentionedInText(corpus, maxLoss)) return null;

  const sizeLabel =
    typeof raw.sizeLabel === "string" && raw.sizeLabel.trim()
      ? raw.sizeLabel.trim()
      : startingBalance >= 1000 && startingBalance % 1000 === 0
        ? `$${startingBalance / 1000}K`
        : `$${startingBalance.toLocaleString("en-US")}`;

  // Avoid duplicating an existing preset with same planName + accountKind + startingBalance
  const dup = existingPresets.find(
    (p) =>
      p.planName.toLowerCase() === planName.toLowerCase() &&
      p.accountKind === accountKind &&
      p.startingBalance === startingBalance,
  );
  if (dup) return null;

  const sample = existingPresets[0];
  const market = firm.markets[0] ?? "futures";
  const sessionClock = sample?.sessionClock ?? (market === "futures" ? "futures" : "cfd");
  const drawdownMode: DrawdownMode = raw.drawdownMode === "static" ? "static" : "dynamic";
  const trailingBasis: TrailingBasis | null =
    drawdownMode === "static" ? null : raw.trailingBasis === "live" ? "live" : "eod";

  const consistencyLimitPct =
    typeof raw.consistencyLimitPct === "number" &&
    raw.consistencyLimitPct > 0 &&
    raw.consistencyLimitPct <= 100 &&
    numberMentionedInText(corpus, raw.consistencyLimitPct)
      ? raw.consistencyLimitPct
      : null;

  const id = `${firm.id}-${slugify(planName)}-${accountKind}-${slugify(sizeLabel)}`;

  return {
    id,
    firmId: firm.id,
    firmName: firm.name,
    market,
    sessionClock,
    planName,
    phase: accountKind === "funded" ? "Funded" : "Evaluation",
    accountKind,
    planTrack: inferPlanTrack(planName, accountKind),
    sizeLabel,
    startingBalance,
    profitTarget:
      accountKind === "evaluation" && typeof raw.profitTarget === "number" && raw.profitTarget > 0
        ? raw.profitTarget
        : null,
    maxLoss,
    drawdownMode,
    trailingBasis,
    lockLevelDelta: typeof raw.lockLevelDelta === "number" ? raw.lockLevelDelta : null,
    payoutLocksFloor: false,
    payoutsLowerDrawdownBalance: true,
    dailyLossLimit:
      typeof raw.dailyLossLimit === "number" && raw.dailyLossLimit > 0 ? raw.dailyLossLimit : null,
    dailyLossMode: raw.dailyLossMode === "hard" ? "hard" : "soft",
    dailyLossOptional: Boolean(raw.dailyLossOptional),
    dailyLossPctOfDayStart: null,
    dailyLossSteps: [],
    consistencyLimitPct,
    consistencyScope:
      consistencyLimitPct != null
        ? raw.consistencyScope === "payout" || accountKind === "funded"
          ? "payout"
          : "pass"
        : null,
    consistencyBasis:
      consistencyLimitPct != null
        ? raw.consistencyBasis === "profit_target" || raw.consistencyBasis === "since_last_payout"
          ? raw.consistencyBasis
          : accountKind === "funded"
            ? "since_last_payout"
            : "total_profit"
        : null,
    consistencyExactIsOver: Boolean(raw.consistencyExactIsOver),
    consistencyWarningOnly: accountKind === "funded",
    minTradingDays:
      typeof raw.minTradingDays === "number" && raw.minTradingDays >= 0 ? raw.minTradingDays : null,
    minDayProfit:
      typeof raw.minDayProfit === "number" && raw.minDayProfit > 0 ? raw.minDayProfit : null,
    maxContracts: typeof raw.maxContracts === "string" && raw.maxContracts.trim() ? raw.maxContracts.trim() : null,
    listPrice: typeof raw.listPrice === "number" && raw.listPrice > 0 ? raw.listPrice : null,
    billingModel: raw.billingModel === "monthly" || raw.billingModel === "one_time" ? raw.billingModel : null,
    activationFee: typeof raw.activationFee === "number" && raw.activationFee >= 0 ? raw.activationFee : null,
    resetFee: typeof raw.resetFee === "number" && raw.resetFee > 0 ? raw.resetFee : null,
    priceCheckedAt: todayYmd,
    verifiedAt: todayYmd,
  };
}

async function extractFirmRulesWithAI(
  firm: PropFirmMeta,
  corpus: string,
  existingPresets: PropPreset[],
): Promise<RawAiFirmExtraction | null> {
  const ai = getOpenRouterConfig();
  if (!ai || !corpus.trim()) return null;

  const compactPresets = existingPresets.slice(0, 35).map((p) => ({
    id: p.id,
    planName: p.planName,
    accountKind: p.accountKind,
    sizeLabel: p.sizeLabel,
    startingBalance: p.startingBalance,
    profitTarget: p.profitTarget,
    maxLoss: p.maxLoss,
    drawdownMode: p.drawdownMode,
    trailingBasis: p.trailingBasis,
    dailyLossLimit: p.dailyLossLimit,
    dailyLossMode: p.dailyLossMode,
    consistencyLimitPct: p.consistencyLimitPct,
    consistencyScope: p.consistencyScope,
    minTradingDays: p.minTradingDays,
    maxContracts: p.maxContracts,
  }));

  const systemPrompt = [
    "You audit official prop trading firm documentation and return STRICT JSON.",
    "Only report facts explicitly present in the provided official website text.",
    "Never invent or guess numbers. Only emit presetUpdates when the official text explicitly states a different rule/number than the existing preset.",
    "Pay special attention to consistency rules in BOTH evaluation AND funded stages, plus funded payout rules (profitSplitPct, bufferUsd, minPayoutUsd, maxPayoutUsd, maxPayoutPctOfProfit, minQualifyingDays, minDayProfitUsd, minCalendarDaysBetweenPayouts, payoutConsistencyPct).",
    "Return JSON matching this schema:",
    "{",
    '  "evaluationConsistency": { "hasConsistency": boolean, "limitPct": number|null, "basis": "total_profit"|"profit_target"|"since_last_payout"|null, "exactIsOver": boolean, "notes": string },',
    '  "fundedConsistency": { "hasConsistency": boolean, "limitPct": number|null, "basis": "total_profit"|"profit_target"|"since_last_payout"|null, "exactIsOver": boolean, "notes": string },',
    '  "presetUpdates": [{ "presetId": string, "changes": object, "evidence": string }],',
    '  "payoutUpdates": [{ "targetKey": string, "changes": { "profitSplitPct"?: number, "bufferUsd"?: number, "minPayoutUsd"?: number, "maxPayoutUsd"?: number|null, "maxPayoutPctOfProfit"?: number|null, "minQualifyingDays"?: number, "minDayProfitUsd"?: number, "minCalendarDaysBetweenPayouts"?: number, "payoutConsistencyPct"?: number|null }, "evidence": string }],',
    '  "newPlans": [{ "planName": string, "accountKind": "evaluation"|"funded", "sizeLabel": string, "startingBalance": number, "profitTarget": number|null, "maxLoss": number, "drawdownMode": "static"|"dynamic", "trailingBasis": "eod"|"live"|null, "dailyLossLimit": number|null, "dailyLossMode": "soft"|"hard", "consistencyLimitPct": number|null, "minTradingDays": number|null, "maxContracts": string|null, "evidence": string }],',
    '  "firmNotes": [string]',
    "}",
  ].join("\n");

  const userPrompt = [
    `Firm: ${firm.name} (${firm.id}) | Website: ${firm.website}`,
    "",
    "Existing presets:",
    JSON.stringify(compactPresets),
    "",
    "Official website text:",
    corpus.slice(0, MAX_TEXT_PER_FIRM),
  ].join("\n");

  const candidateModels = [...new Set(["nvidia/nemotron-3.5-super-vl:free", "openrouter/free", ...ai.models])];
  for (const model of candidateModels) {
    for (const plain of [false, true]) {
      try {
        const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          signal: AbortSignal.timeout(AI_TIMEOUT_MS),
          headers: {
            Authorization: `Bearer ${ai.apiKey}`,
            "Content-Type": "application/json",
            "X-Title": "EdgeBook Prop Rules Sync",
          },
          body: JSON.stringify({
            model,
            temperature: 0,
            max_tokens: 2000,
            ...(plain ? {} : { response_format: { type: "json_object" } }),
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          }),
        });
        if (!res.ok) {
          if (!plain && (res.status === 400 || res.status === 422)) continue;
          break;
        }
        const payload = (await res.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const rawContent = payload.choices?.[0]?.message?.content?.trim();
        if (!rawContent) break;
        const jsonMatch = rawContent.match(/\{[\s\S]*\}/);
        const jsonText = (jsonMatch ? jsonMatch[0] : rawContent)
          .replace(/^```(?:json)?\s*/i, "")
          .replace(/\s*```$/i, "");
        return JSON.parse(jsonText) as RawAiFirmExtraction;
      } catch {
        break;
      }
    }
  }
  return null;
}

function validatePayoutChanges(
  raw: Partial<PropPayoutPolicy> | undefined,
  corpus: string,
): Partial<PropPayoutPolicy> | null {
  if (!raw || typeof raw !== "object") return null;
  const patch: Partial<PropPayoutPolicy> = {};
  let count = 0;
  const numKeys = [
    "profitSplitPct",
    "bufferUsd",
    "minPayoutUsd",
    "maxPayoutUsd",
    "maxPayoutPctOfProfit",
    "minQualifyingDays",
    "minDayProfitUsd",
    "minCalendarDaysBetweenPayouts",
    "payoutConsistencyPct",
  ] as const;
  for (const k of numKeys) {
    const val = raw[k];
    if (typeof val === "number" && Number.isFinite(val) && val >= 0 && numberMentionedInText(corpus, val)) {
      if ((k === "profitSplitPct" || k === "maxPayoutPctOfProfit" || k === "payoutConsistencyPct") && val > 100) continue;
      (patch as Record<string, unknown>)[k] = val;
      count++;
    } else if (val === null && (k === "maxPayoutUsd" || k === "maxPayoutPctOfProfit" || k === "payoutConsistencyPct")) {
      (patch as Record<string, unknown>)[k] = null;
      count++;
    }
  }
  return count > 0 ? patch : null;
}

async function syncSingleFirm(
  firm: PropFirmMeta,
  todayYmd: string,
  prevState: PropRefreshState | null,
  force: boolean,
): Promise<{
  firmInfo: FirmLiveSyncInfo;
  presetOverrides: Record<string, PropPresetOverride>;
  payoutOverrides: Record<string, Partial<PropPayoutPolicy>>;
  addedPresets: PropPreset[];
  firmNotes: string[] | null;
}> {
  const allowedHosts = allowedHostsForFirm(firm);
  const seedUrls: string[] = [];
  const seen = new Set<string>();
  const addSeed = (raw: string) => {
    const full = raw.startsWith("http") ? raw : `https://${raw}`;
    const norm = normalizeUrlNoHash(full);
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      seedUrls.push(norm);
    }
  };
  for (const s of firm.sources) addSeed(s);
  if (firm.website) addSeed(firm.website);

  const initialPages = await Promise.all(
    seedUrls.slice(0, MAX_SOURCES_PER_FIRM).map((u) => fetchOfficialPage(u)),
  );

  // Discover up to MAX_DISCOVERED_LINKS new rule/plan pages linked from initial official pages
  const discoveredUrls: string[] = [];
  for (const page of initialPages) {
    if (!page.ok || !page.html) continue;
    const links = extractOfficialPlanLinks(page.html, page.url, allowedHosts, seen);
    for (const l of links) {
      discoveredUrls.push(l);
      if (discoveredUrls.length >= MAX_DISCOVERED_LINKS) break;
    }
    if (discoveredUrls.length >= MAX_DISCOVERED_LINKS) break;
  }

  const extraPages = discoveredUrls.length > 0
    ? await Promise.all(discoveredUrls.map((u) => fetchOfficialPage(u)))
    : [];

  const allPages = [...initialPages, ...extraPages];
  const okPages = allPages.filter((p) => p.ok && p.text.length > 0);
  const blockedUrls = allPages.filter((p) => p.blocked).map((p) => p.url);

  const existingPresets = presetsForFirm(firm.id);
  const prevInfo = prevState?.firmLiveInfo?.[firm.id];
  const prevFirmOverrides: Record<string, PropPresetOverride> = {};
  for (const p of existingPresets) {
    if (prevState?.presetOverrides?.[p.id]) {
      prevFirmOverrides[p.id] = prevState.presetOverrides[p.id];
    }
  }
  const prevFirmPayoutOverrides: Record<string, Partial<PropPayoutPolicy>> = {};
  if (prevState?.payoutOverrides) {
    for (const [k, v] of Object.entries(prevState.payoutOverrides)) {
      if (k === firm.id || k.startsWith(`${firm.id}:`) || k.startsWith(`${firm.id}-`)) {
        prevFirmPayoutOverrides[k] = v;
      }
    }
  }
  const prevFirmAdded = (prevState?.addedPresets ?? []).filter((p) => p.firmId === firm.id);

  // If official site couldn't be read (network error or anti-bot gate), preserve prior verified rules without overwriting.
  if (okPages.length === 0) {
    return {
      firmInfo: {
        firmId: firm.id,
        verifiedAt: prevInfo?.verifiedAt ?? firm.verifiedAt,
        reachable: false,
        contentHash: prevInfo?.contentHash,
        fetchedUrls: [],
        blockedUrls: blockedUrls.length > 0 ? blockedUrls : undefined,
        evaluationConsistency: prevInfo?.evaluationConsistency ?? emptyStageConsistency(),
        fundedConsistency: prevInfo?.fundedConsistency ?? emptyStageConsistency(),
        notes: prevInfo?.notes,
      },
      presetOverrides: prevFirmOverrides,
      payoutOverrides: prevFirmPayoutOverrides,
      addedPresets: prevFirmAdded,
      firmNotes: prevState?.firmNotes?.[firm.id] ?? null,
    };
  }

  const corpus = okPages.map((p) => `=== SOURCE: ${p.url} ===\n${p.text}`).join("\n\n");
  const contentHash = crypto.createHash("sha256").update(corpus).digest("hex").slice(0, 16);

  // Content unchanged since last live extraction -> fast daily bump of verifiedAt without redundant AI calls.
  if (!force && prevInfo && prevInfo.contentHash === contentHash && prevInfo.reachable) {
    return {
      firmInfo: {
        ...prevInfo,
        verifiedAt: todayYmd,
        fetchedUrls: okPages.map((p) => p.url),
        blockedUrls: blockedUrls.length > 0 ? blockedUrls : undefined,
      },
      presetOverrides: prevFirmOverrides,
      payoutOverrides: prevFirmPayoutOverrides,
      addedPresets: prevFirmAdded,
      firmNotes: prevState?.firmNotes?.[firm.id] ?? null,
    };
  }

  const deterministic = extractConsistencySignalsFromText(corpus, firm.id, existingPresets);
  const aiResult = await extractFirmRulesWithAI(firm, corpus, existingPresets);

  const evalCons =
    sanitizeStageConsistency(aiResult?.evaluationConsistency) ?? deterministic.evaluation;
  const fundedCons =
    sanitizeStageConsistency(aiResult?.fundedConsistency) ?? deterministic.funded;

  const nextOverrides: Record<string, PropPresetOverride> = { ...prevFirmOverrides };
  const changeSummary: string[] = [];

  if (Array.isArray(aiResult?.presetUpdates)) {
    const presetMap = new Map(existingPresets.map((p) => [p.id, p]));
    for (const upd of aiResult.presetUpdates) {
      if (!upd?.presetId || !upd.changes || !upd.evidence) continue;
      const target = presetMap.get(upd.presetId);
      if (!target) continue;
      const validated = validatePresetChanges(upd.changes, target, corpus);
      if (validated) {
        nextOverrides[target.id] = {
          ...(nextOverrides[target.id] ?? {}),
          ...validated.patch,
          verifiedAt: todayYmd,
        };
        changeSummary.push(`${target.planName} ${target.sizeLabel}: ${validated.summary.join(", ")}`);
      }
    }
  }

  const nextPayoutOverrides: Record<string, Partial<PropPayoutPolicy>> = { ...prevFirmPayoutOverrides };
  if (Array.isArray(aiResult?.payoutUpdates)) {
    for (const pu of aiResult.payoutUpdates) {
      if (!pu?.targetKey || !pu.changes) continue;
      const validated = validatePayoutChanges(pu.changes, corpus);
      if (validated) {
        const scopedKey = pu.targetKey.startsWith(firm.id) ? pu.targetKey : `${firm.id}:${pu.targetKey}`;
        nextPayoutOverrides[scopedKey] = { ...(nextPayoutOverrides[scopedKey] ?? {}), ...validated };
        changeSummary.push(`Payout (${scopedKey}): updated rules`);
      }
    }
  }

  const nextAdded: PropPreset[] = [...prevFirmAdded];
  const addedIds = new Set(nextAdded.map((p) => p.id));
  if (Array.isArray(aiResult?.newPlans)) {
    for (const np of aiResult.newPlans) {
      const validated = validateNewPlan(np, firm, [...existingPresets, ...nextAdded], todayYmd, corpus);
      if (validated && !addedIds.has(validated.id)) {
        nextAdded.push(validated);
        addedIds.add(validated.id);
        changeSummary.push(`New plan discovered: ${validated.planName} (${validated.accountKind}) ${validated.sizeLabel}`);
      }
    }
  }

  const firmNotes =
    Array.isArray(aiResult?.firmNotes) && aiResult.firmNotes.length > 0
      ? aiResult.firmNotes
          .filter((n): n is string => typeof n === "string" && n.trim().length > 0)
          .map((n) => n.trim().slice(0, 240))
          .slice(0, 6)
      : prevState?.firmNotes?.[firm.id] ?? null;

  return {
    firmInfo: {
      firmId: firm.id,
      verifiedAt: todayYmd,
      reachable: true,
      contentHash,
      fetchedUrls: okPages.map((p) => p.url),
      blockedUrls: blockedUrls.length > 0 ? blockedUrls : undefined,
      evaluationConsistency: evalCons,
      fundedConsistency: fundedCons,
      notes: firmNotes ?? undefined,
      lastChangeSummary: changeSummary.length > 0 ? changeSummary : undefined,
    },
    presetOverrides: nextOverrides,
    payoutOverrides: nextPayoutOverrides,
    addedPresets: nextAdded,
    firmNotes,
  };
}

/**
 * Fetch live rules & consistency stage data from official prop firm websites,
 * detect updated rules or newly launched plans, and build a new `PropRefreshState`.
 */
export async function runLivePropRulesSync(opts?: {
  prevState?: PropRefreshState | null;
  force?: boolean;
  firmId?: string;
}): Promise<PropRefreshState> {
  const now = new Date();
  const todayYmd = now.toISOString().slice(0, 10);
  const prevState = opts?.prevState ?? null;
  const force = Boolean(opts?.force);

  const targetFirms = opts?.firmId
    ? PROP_FIRMS.filter((f) => f.id === opts.firmId)
    : PROP_FIRMS;

  const results: Array<{
    firmInfo: FirmLiveSyncInfo;
    presetOverrides: Record<string, PropPresetOverride>;
    payoutOverrides: Record<string, Partial<PropPayoutPolicy>>;
    addedPresets: PropPreset[];
    firmNotes: string[] | null;
  }> = [];

  for (let i = 0; i < targetFirms.length; i += FIRM_CONCURRENCY) {
    const batch = targetFirms.slice(i, i + FIRM_CONCURRENCY);
    const batchRes = await Promise.all(
      batch.map((firm) => syncSingleFirm(firm, todayYmd, prevState, force)),
    );
    results.push(...batchRes);
  }

  const presetOverrides: Record<string, PropPresetOverride> = {
    ...(opts?.firmId ? prevState?.presetOverrides ?? {} : {}),
  };
  const payoutOverrides: Record<string, Partial<PropPayoutPolicy>> = {
    ...(opts?.firmId ? prevState?.payoutOverrides ?? {} : {}),
  };
  const addedPresets: PropPreset[] = opts?.firmId
    ? (prevState?.addedPresets ?? []).filter((p) => p.firmId !== opts.firmId)
    : [];
  const firmVerifiedAt: Record<string, string> = {
    ...(prevState?.firmVerifiedAt ?? {}),
  };
  const firmNotes: Record<string, string[]> = {
    ...(prevState?.firmNotes ?? {}),
  };
  const firmLiveInfo: Record<string, FirmLiveSyncInfo> = {
    ...(prevState?.firmLiveInfo ?? {}),
  };

  let reachableFirms = 0;
  for (const r of results) {
    firmLiveInfo[r.firmInfo.firmId] = r.firmInfo;
    if (r.firmInfo.reachable) {
      reachableFirms += 1;
      firmVerifiedAt[r.firmInfo.firmId] = todayYmd;
    }
    Object.assign(presetOverrides, r.presetOverrides);
    Object.assign(payoutOverrides, r.payoutOverrides);
    for (const p of r.addedPresets) {
      addedPresets.push(p);
    }
    if (r.firmNotes && r.firmNotes.length > 0) {
      firmNotes[r.firmInfo.firmId] = r.firmNotes;
    }
  }

  return {
    lastRefreshedAt: now.toISOString(),
    nextRefreshAt: computeNextRefreshAt(now.getTime()),
    presetOverrides,
    payoutOverrides,
    addedPresets,
    firmVerifiedAt,
    firmNotes,
    firmLiveInfo,
    checkedFirms: results.length,
    reachableFirms,
    updatedPresetsCount: Object.keys(presetOverrides).length,
    addedPresetsCount: addedPresets.length,
  };
}
