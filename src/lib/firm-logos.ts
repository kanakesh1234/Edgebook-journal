import { firmMetaById, PROP_FIRMS, type PropFirmMeta } from "./prop-presets";
import type { Challenge } from "./types";

/**
 * Phase L — Firm logo registry, existing `/firms/*` integration, initials
 * fallback, and non-destructive backward-compatible challenge firm resolver.
 *
 * HARD RULES:
 * - Zero scraping, zero hotlinking.
 * - Priority:
 *   1. Existing local `/firms/*` asset via `FirmLogo` + `firmMetaById` (PROP_FIRMS).
 *   2. Validated local custom uploaded logo (`data:image/...` or `/firm-logos/...`).
 *   3. Approved local file in `public/firm-logos/` listed in `APPROVED_FIRM_LOGO_FILES`.
 *   4. Initials / monogram fallback as last resort (never replaces an existing logo).
 */

export interface FirmLogoPreset {
  id: "myfundedperps" | "vest-markets" | "tradeify-perps" | "other";
  name: string;
  initials: string;
  aliases: readonly string[];
  /** Tailwind tone tokens for light and dark initials fallback badges. */
  toneClass: string;
}

export const FIRM_LOGO_PRESETS: readonly FirmLogoPreset[] = [
  {
    id: "myfundedperps",
    name: "MyFundedPerps",
    initials: "MF",
    aliases: ["myfundedperps", "my-funded-perps", "my funded perps", "myfundedperpetuals", "mfp"],
    toneClass:
      "border-sky-500/25 bg-sky-500/12 text-sky-700 dark:border-sky-400/30 dark:bg-sky-400/15 dark:text-sky-300",
  },
  {
    id: "vest-markets",
    name: "Vest Markets",
    initials: "VM",
    aliases: ["vest-markets", "vestmarkets", "vest markets", "vest"],
    toneClass:
      "border-violet-500/25 bg-violet-500/12 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/15 dark:text-violet-300",
  },
  {
    id: "tradeify-perps",
    name: "Tradeify Perps",
    initials: "TP",
    aliases: ["tradeify-perps", "tradeifyperps", "tradeify perps"],
    toneClass:
      "border-emerald-500/25 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/15 dark:text-emerald-300",
  },
  {
    id: "other",
    name: "Other / Custom",
    initials: "CU",
    aliases: ["other", "custom"],
    toneClass:
      "border-line-strong bg-raised text-ink dark:border-line-strong dark:bg-raised dark:text-ink",
  },
] as const;

/**
 * Approved local files placed in `public/firm-logos/` (additive on top of
 * existing `public/firms/` assets in `FIRM_LOGO_SRC`).
 */
export const APPROVED_FIRM_LOGO_FILES: Readonly<Record<string, string>> = Object.freeze({});

/** Extra aliases mapping legacy/shorthand names to canonical `PROP_FIRMS` IDs. */
const EXTRA_PROP_FIRM_ALIASES: ReadonlyArray<{ alias: string; firmId: string }> = [
  { alias: "my-funded-perps", firmId: "myfundedperps" },
  { alias: "my funded perps", firmId: "myfundedperps" },
  { alias: "myfundedperpetuals", firmId: "myfundedperps" },
  { alias: "mfp", firmId: "myfundedperps" },
  { alias: "vest markets", firmId: "vest-markets" },
  { alias: "vestmarkets", firmId: "vest-markets" },
  { alias: "vest", firmId: "vest-markets" },
  { alias: "tradeify perps", firmId: "tradeify-perps" },
  { alias: "tradeifyperps", firmId: "tradeify-perps" },
  { alias: "lucid trading", firmId: "lucid-trading" },
  { alias: "lucidflex", firmId: "lucid-trading" },
  { alias: "lucidpro", firmId: "lucid-trading" },
  { alias: "luciddirect", firmId: "lucid-trading" },
  { alias: "luciddaily", firmId: "lucid-trading" },
  { alias: "lucid", firmId: "lucid-trading" },
  { alias: "mffu", firmId: "myfundedfutures" },
  { alias: "tpt", firmId: "take-profit-trader" },
];

/** Fallback palette for non-preset firms (deterministic by name hash). */
const FALLBACK_TONES = [
  "border-amber-500/25 bg-amber-500/12 text-amber-800 dark:border-amber-400/30 dark:bg-amber-400/15 dark:text-amber-300",
  "border-teal-500/25 bg-teal-500/12 text-teal-800 dark:border-teal-400/30 dark:bg-teal-400/15 dark:text-teal-300",
  "border-indigo-500/25 bg-indigo-500/12 text-indigo-800 dark:border-indigo-400/30 dark:bg-indigo-400/15 dark:text-indigo-300",
  "border-rose-500/25 bg-rose-500/12 text-rose-800 dark:border-rose-400/30 dark:bg-rose-400/15 dark:text-rose-300",
  "border-cyan-500/25 bg-cyan-500/12 text-cyan-800 dark:border-cyan-400/30 dark:bg-cyan-400/15 dark:text-cyan-300",
] as const;

export const MAX_CUSTOM_LOGO_BYTES = 256 * 1024; // 256 KB
export const ALLOWED_CUSTOM_LOGO_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/svg+xml",
]);

export function validateCustomLogoFile(file: { type: string; size: number }): { ok: true } | { ok: false; error: string } {
  if (!ALLOWED_CUSTOM_LOGO_TYPES.has(file.type)) {
    return { ok: false, error: "Unsupported format. Use PNG, SVG, WebP, or JPEG." };
  }
  if (file.size <= 0) {
    return { ok: false, error: "File is empty." };
  }
  if (file.size > MAX_CUSTOM_LOGO_BYTES) {
    return { ok: false, error: "Logo must be 256 KB or smaller." };
  }
  return { ok: true };
}

/** Rejects remote URLs (http/https) so external hotlinking can never occur. */
export function isSafeLocalLogoSrc(src?: string | null): src is string {
  if (!src || typeof src !== "string") return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.includes("..")) return false;
  if (trimmed.startsWith("/firms/") || trimmed.startsWith("/firm-logos/")) return true;
  if (/^data:image\/(png|jpeg|webp|svg\+xml);base64,/i.test(trimmed)) return true;
  return false;
}

/** Deterministic 1–2 character initials for any firm or account name. */
export function computeFirmInitials(name?: string | null): string {
  if (!name) return "AC";
  const cleaned = name
    .replace(/[^a-zA-Z0-9\s-]/g, " ")
    .trim();
  if (!cleaned) return "AC";
  const words = cleaned.split(/[\s-]+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  const single = words[0];
  return single.slice(0, 2).toUpperCase();
}

function normalizeKey(value?: string | null): string {
  return (value ?? "").trim().toLowerCase().replace(/[_\s]+/g, " ");
}

function matchesAlias(candidate: string, alias: string): boolean {
  return (
    candidate === alias ||
    candidate.startsWith(`${alias} `) ||
    candidate.startsWith(`${alias}-`)
  );
}

/**
 * Resolve a challenge/account to its existing `PropFirmMeta` in `PROP_FIRMS`
 * (which powers `FirmLogo` and `/firms/*` assets).
 * Checks exact `firmId` first, then `firmName`, then (for legacy rows without
 * `firmId`/`firmName`) a prefix/alias match on `name`.
 */
export function resolvePropFirmMeta(source?: ChallengeBadgeSource | null): PropFirmMeta | null {
  if (!source) return null;

  const direct = firmMetaById(source.firmId?.trim());
  if (direct) return direct;

  const lookup = (raw?: string | null): PropFirmMeta | null => {
    const cand = normalizeKey(raw);
    if (!cand) return null;

    // 1. Exact ID or exact name match across PROP_FIRMS (longest ID/name first)
    const sortedFirms = [...PROP_FIRMS].sort((a, b) => b.name.length - a.name.length);
    for (const firm of sortedFirms) {
      const idNorm = normalizeKey(firm.id);
      const nameNorm = normalizeKey(firm.name);
      if (cand === idNorm || cand === nameNorm) return firm;
    }

    // 2. Explicit aliases (longest first so "tradeify perps" wins over "tradeify")
    const sortedAliases = [...EXTRA_PROP_FIRM_ALIASES].sort((a, b) => b.alias.length - a.alias.length);
    for (const { alias, firmId } of sortedAliases) {
      if (matchesAlias(cand, alias)) {
        const hit = firmMetaById(firmId);
        if (hit) return hit;
      }
    }

    // 3. Prefix match against PROP_FIRMS names/IDs
    for (const firm of sortedFirms) {
      const idNorm = normalizeKey(firm.id);
      const nameNorm = normalizeKey(firm.name);
      if (matchesAlias(cand, nameNorm) || matchesAlias(cand, idNorm)) return firm;
    }

    return null;
  };

  return (
    lookup(source.firmId) ??
    lookup(source.firmName) ??
    (!source.firmId?.trim() && !source.firmName?.trim() ? lookup(source.name) : null)
  );
}

/** Match a firmId or firmName to one of the canonical Phase L presets, if applicable. */
export function matchFirmPreset(firmId?: string | null, firmName?: string | null): FirmLogoPreset | null {
  const candidates = [normalizeKey(firmId), normalizeKey(firmName)].filter(Boolean);
  for (const cand of candidates) {
    for (const preset of FIRM_LOGO_PRESETS) {
      if (preset.id === "other") continue;
      if (preset.aliases.some((alias) => matchesAlias(cand, alias))) {
        return preset;
      }
    }
  }
  return null;
}

function deterministicTone(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_TONES[hash % FALLBACK_TONES.length];
}

export interface ResolvedFirmBadge {
  firmId: string | null;
  propFirm: PropFirmMeta | null;
  displayName: string;
  initials: string;
  /** Local `/firm-logos/...` or validated `data:image/...` URL (tiers 2 & 3). */
  logoSrc: string | null;
  /** Validated local custom upload URL (tier 2). */
  customLogoSrc: string | null;
  toneClass: string;
  alt: string;
}

export type ChallengeBadgeSource = Partial<Pick<Challenge, "firmId" | "firmName" | "name">> & {
  /** Optional local custom logo data URL or `/firm-logos/...` path. */
  customLogoUrl?: string | null;
};

/**
 * Resolve badge rendering details for a challenge or account.
 * Backward compatible: works cleanly when `firmId` and `firmName` are absent.
 */
export function resolveFirmBadge(source?: ChallengeBadgeSource | null): ResolvedFirmBadge {
  const rawFirmId = source?.firmId?.trim() || null;
  const rawFirmName = source?.firmName?.trim() || null;
  const rawName = source?.name?.trim() || null;

  const propFirm = resolvePropFirmMeta(source);
  const preset =
    matchFirmPreset(propFirm?.id ?? rawFirmId, rawFirmName) ??
    (!rawFirmId && !rawFirmName ? matchFirmPreset(null, rawName) : null);

  const displayName = rawFirmName || propFirm?.name || preset?.name || rawName || "Account";
  const canonicalId = propFirm?.id ?? preset?.id ?? rawFirmId;
  const initials = propFirm?.monogram ?? (preset ? preset.initials : computeFirmInitials(displayName));
  const toneClass = preset ? preset.toneClass : deterministicTone(canonicalId || displayName);

  // Strict local-only resolution for tier 2 (custom upload) and tier 3 (public/firm-logos/).
  const customLogoSrc =
    source?.customLogoUrl && isSafeLocalLogoSrc(source.customLogoUrl)
      ? source.customLogoUrl.trim()
      : null;

  const approvedFile =
    (canonicalId && APPROVED_FIRM_LOGO_FILES[canonicalId]) ||
    (rawFirmId && APPROVED_FIRM_LOGO_FILES[rawFirmId]) ||
    null;

  let logoSrc: string | null = null;
  if (customLogoSrc) {
    logoSrc = customLogoSrc;
  } else if (approvedFile && isSafeLocalLogoSrc(`/firm-logos/${approvedFile}`)) {
    logoSrc = `/firm-logos/${approvedFile}`;
  }

  return {
    firmId: canonicalId,
    propFirm,
    displayName,
    initials,
    logoSrc,
    customLogoSrc,
    toneClass,
    alt: `${displayName} logo`,
  };
}

/**
 * Non-destructive, idempotent backward-compatible normalizer for saved challenges.
 * - Preserves every existing field on old challenges.
 * - Keeps `firmId` optional (never invents one for generic/personal challenges like "paper").
 * - Canonicalizes known aliases to match `PROP_FIRMS` IDs (e.g. "my-funded-perps" -> "myfundedperps")
 *   so `firmMetaById` and `FirmLogo` always match.
 */
export function migrateChallengeFirmFields<T extends Pick<Challenge, "id" | "name" | "firmId" | "firmName">>(
  challenge: T,
): T {
  const existingId = challenge.firmId?.trim();
  if (!existingId) {
    return challenge;
  }
  const propFirm = resolvePropFirmMeta({ firmId: existingId, firmName: challenge.firmName });
  if (!propFirm || propFirm.id === existingId) {
    return challenge;
  }
  return {
    ...challenge,
    firmId: propFirm.id,
    firmName: challenge.firmName?.trim() || propFirm.name,
  };
}
