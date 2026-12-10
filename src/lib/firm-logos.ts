import type { Challenge } from "./types";

/**
 * Phase L — Firm logo registry, initials fallback, and non-destructive
 * backward-compatible challenge firm resolver.
 *
 * HARD RULES:
 * - Zero scraping, zero hotlinking.
 * - Only local files explicitly placed in `public/firm-logos/` and listed in
 *   `APPROVED_FIRM_LOGO_FILES` (or validated local custom uploads) may render
 *   as `<img>`. Every other firm renders a crisp initials badge.
 */

export interface FirmLogoPreset {
  id: "my-funded-perps" | "vest-markets" | "tradeify-perps" | "other";
  name: string;
  initials: string;
  aliases: readonly string[];
  /** Tailwind tone tokens for light and dark initials badges. */
  toneClass: string;
}

export const FIRM_LOGO_PRESETS: readonly FirmLogoPreset[] = [
  {
    id: "my-funded-perps",
    name: "My Funded Perps",
    initials: "MF",
    aliases: ["my-funded-perps", "myfundedperps", "my funded perps", "myfundedperpetuals", "mfp"],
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
 * Approved local files placed in `public/firm-logos/`.
 * Currently empty (0 files in `public/firm-logos/`) — all firms fall back to
 * initials badges until the user adds official brand-kit assets there.
 */
export const APPROVED_FIRM_LOGO_FILES: Readonly<Record<string, string>> = Object.freeze({});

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
  if (!trimmed) return false;
  if (trimmed.startsWith("/firm-logos/") && !trimmed.includes("..")) return true;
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

/** Match a firmId or firmName to one of the canonical Phase L presets, if applicable. */
export function matchFirmPreset(firmId?: string | null, firmName?: string | null): FirmLogoPreset | null {
  const candidates = [normalizeKey(firmId), normalizeKey(firmName)].filter(Boolean);
  for (const cand of candidates) {
    for (const preset of FIRM_LOGO_PRESETS) {
      if (preset.id === "other") continue;
      if (preset.aliases.some((alias) => cand === alias || cand.startsWith(`${alias} `))) {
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
  displayName: string;
  initials: string;
  logoSrc: string | null;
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

  const preset =
    matchFirmPreset(rawFirmId, rawFirmName) ??
    (!rawFirmId && !rawFirmName ? matchFirmPreset(null, rawName) : null);

  const displayName = rawFirmName || preset?.name || rawName || "Account";
  const canonicalId = preset?.id ?? rawFirmId;
  const initials = preset ? preset.initials : computeFirmInitials(displayName);
  const toneClass = preset ? preset.toneClass : deterministicTone(canonicalId || displayName);

  // Strict local-only resolution: approved file in /firm-logos/ OR validated local custom upload.
  const approvedFile =
    (canonicalId && APPROVED_FIRM_LOGO_FILES[canonicalId]) ||
    (rawFirmId && APPROVED_FIRM_LOGO_FILES[rawFirmId]) ||
    null;

  let logoSrc: string | null = null;
  if (source?.customLogoUrl && isSafeLocalLogoSrc(source.customLogoUrl)) {
    logoSrc = source.customLogoUrl;
  } else if (approvedFile && isSafeLocalLogoSrc(`/firm-logos/${approvedFile}`)) {
    logoSrc = `/firm-logos/${approvedFile}`;
  }

  return {
    firmId: canonicalId,
    displayName,
    initials,
    logoSrc,
    toneClass,
    alt: `${displayName} logo`,
  };
}

/**
 * Non-destructive, idempotent backward-compatible normalizer for saved challenges.
 * - Preserves every existing field on old challenges.
 * - Keeps `firmId` optional (never invents one for generic/personal challenges like "paper").
 * - Canonicalizes known legacy aliases when `firmId` is already present (e.g. "myfundedperps" -> "my-funded-perps").
 */
export function migrateChallengeFirmFields<T extends Pick<Challenge, "id" | "name" | "firmId" | "firmName">>(
  challenge: T,
): T {
  const existingId = challenge.firmId?.trim();
  if (!existingId) {
    return challenge;
  }
  const preset = matchFirmPreset(existingId, challenge.firmName);
  if (!preset || preset.id === existingId) {
    return challenge;
  }
  return {
    ...challenge,
    firmId: preset.id,
    firmName: challenge.firmName?.trim() || preset.name,
  };
}
