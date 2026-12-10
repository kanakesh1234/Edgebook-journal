"use client";

import { useState } from "react";
import { resolveFirmBadge, type ChallengeBadgeSource } from "@/lib/firm-logos";
import { cn } from "@/lib/utils";

export type FirmBadgeSize = "xs" | "sm" | "md";

const SIZE_CLASSES: Record<FirmBadgeSize, string> = {
  xs: "h-5 w-5 rounded-[6px] text-[9px] tracking-[0.02em]",
  sm: "h-7 w-7 rounded-[8px] text-[10.5px] tracking-[0.03em]", // 28px — lists & rows
  md: "h-10 w-10 rounded-[11px] text-[13px] tracking-[0.03em]", // 40px — cards & headers
};

/**
 * Rounded-square firm badge with strict local-only logo rendering and automatic
 * initials fallback. Fixed dimensions (`shrink-0`) keep layouts stable when a
 * logo file is missing or fails to load.
 */
export function FirmBadge({
  source,
  size = "sm",
  className,
}: {
  source?: ChallengeBadgeSource | null;
  size?: FirmBadgeSize;
  className?: string;
}) {
  const badge = resolveFirmBadge(source);
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(badge.logoSrc) && !imgFailed;

  if (showImage && badge.logoSrc) {
    return (
      <span
        className={cn(
          "relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-line bg-surface p-1 shadow-[inset_0_1px_0_rgb(255_255_255/0.35)] dark:bg-raised dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.06)]",
          SIZE_CLASSES[size],
          className,
        )}
      >
        <img
          src={badge.logoSrc}
          alt={badge.alt}
          draggable={false}
          onError={() => setImgFailed(true)}
          className="h-full w-full object-contain"
        />
      </span>
    );
  }

  return (
    <span
      role="img"
      aria-label={badge.alt}
      title={badge.displayName}
      className={cn(
        "inline-flex shrink-0 select-none items-center justify-center border font-semibold leading-none",
        SIZE_CLASSES[size],
        badge.toneClass,
        className,
      )}
    >
      {badge.initials}
    </span>
  );
}
