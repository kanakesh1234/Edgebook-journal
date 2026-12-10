"use client";

import { useState } from "react";
import { FIRM_LOGO_SRC, FirmLogo } from "@/components/lab/firm-logo";
import { resolveFirmBadge, type ChallengeBadgeSource } from "@/lib/firm-logos";
import { cn } from "@/lib/utils";

export type FirmBadgeSize = "xs" | "sm" | "md" | "lg";

const SIZE_CLASSES: Record<FirmBadgeSize, string> = {
  xs: "h-5 w-5 rounded-[6px] text-[8.5px]",
  sm: "h-8 w-8 rounded-[9px] text-[10.5px]",
  md: "h-10 w-10 rounded-[12px] text-[12px]",
  lg: "h-11 w-11 rounded-[13px] text-[13px]",
};

/**
 * Wrapper around the existing `FirmLogo` component with additive support for
 * custom local uploads and `public/firm-logos/` assets.
 *
 * Strict priority:
 * 1. Existing `FirmLogo` asset (`public/firms/*` via `FIRM_LOGO_SRC`) — pixel-for-pixel.
 * 2. Validated local custom uploaded logo (`customLogoUrl`).
 * 3. Approved local file in `public/firm-logos/`.
 * 4. Monogram / initials fallback as last resort (never replaces an existing logo).
 */
export function FirmBadge({
  source,
  size = "sm",
  eager = false,
  className,
}: {
  source?: ChallengeBadgeSource | null;
  size?: FirmBadgeSize;
  eager?: boolean;
  className?: string;
}) {
  const badge = resolveFirmBadge(source);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  // Priority 1: Existing FirmLogo mechanism (`/firms/*` via FIRM_LOGO_SRC).
  if (badge.propFirm && FIRM_LOGO_SRC[badge.propFirm.id]) {
    return (
      <FirmLogo
        firm={badge.propFirm}
        fallbackMonogram={badge.initials}
        size={size}
        eager={eager}
        className={className}
      />
    );
  }

  // Priority 2 & 3: Local custom upload or approved `/firm-logos/*` asset.
  const additiveSrc = badge.customLogoSrc ?? badge.logoSrc;
  if (additiveSrc && failedSrc !== additiveSrc) {
    return (
      <span
        className={cn(
          "relative grid shrink-0 place-items-center overflow-hidden border border-line bg-raised select-none",
          SIZE_CLASSES[size],
          className,
        )}
      >
        <img
          src={additiveSrc}
          alt={badge.alt}
          loading={eager ? "eager" : "lazy"}
          decoding={eager ? "sync" : "async"}
          draggable={false}
          onError={() => setFailedSrc(additiveSrc)}
          className="h-full w-full object-cover"
        />
      </span>
    );
  }

  // Priority 4: Last-resort monogram via existing FirmLogo (preserves pre-Phase-L styling).
  return (
    <FirmLogo
      firm={badge.propFirm}
      fallbackMonogram={badge.initials}
      size={size}
      eager={eager}
      className={className}
    />
  );
}
