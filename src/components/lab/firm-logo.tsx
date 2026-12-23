"use client";

import { useState } from "react";
import type { PropFirmMeta } from "@/lib/prop-presets";
import { FIRM_LOGO_DATA_URI } from "@/lib/firm-logo-data";
import { cn } from "@/lib/utils";

/** Local official icon paths for firms in PROP_FIRMS (monogram fallback when absent). */
export const FIRM_LOGO_SRC: Record<string, string> = {
  topstep: "/firms/topstep.png",
  apex: "/firms/apex.jpg",
  myfundedfutures: "/firms/myfundedfutures.png",
  "lucid-trading": "/firms/lucid-trading.png",
  "alpha-futures": "/firms/alpha-futures.jpg",
  tradeify: "/firms/tradeify.png",
  "take-profit-trader": "/firms/take-profit-trader.png",
  fundednext: "/firms/fundednext.png",
  tradeday: "/firms/tradeday.png",
  earn2trade: "/firms/earn2trade.png",
  bulenox: "/firms/bulenox.png",
  ftmo: "/firms/ftmo.png",
  the5ers: "/firms/the5ers.png",
  "blue-guardian": "/firms/blue-guardian.jpg",
  fxify: "/firms/fxify.png",
  brightfunded: "/firms/brightfunded.png",
  fundingpips: "/firms/fundingpips.png",
  "e8-markets": "/firms/e8-markets.png",
  "funded-trading-plus": "/firms/funded-trading-plus.png",
  "alpha-capital-group": "/firms/alpha-capital-group.png",
  "elite-trader-funding": "/firms/elite-trader-funding.png",
  "top-one-futures": "/firms/top-one-futures.png",
  "vest-markets": "/firms/vest-markets.svg",
  myfundedperps: "/firms/myfundedperps.png",
  "tradeify-perps": "/firms/tradeify-perps.png",
  "city-traders-imperium": "/firms/city-traders-imperium.png",
  "hola-prime": "/firms/hola-prime.png",
  breakout: "/firms/breakout.png",
  "blusky-trading": "/firms/blusky-trading.png",
  rebelsfunding: "/firms/rebelsfunding.png",
  "lark-funding": "/firms/lark-funding.png",
  hyrotrader: "/firms/hyrotrader.png",
};

const SIZE_STYLES = {
  xs: "h-5 w-5 rounded-[6px] text-[8.5px]",
  sm: "h-8 w-8 rounded-[9px] text-[10.5px]",
  md: "h-10 w-10 rounded-[12px] text-[12px]",
  lg: "h-11 w-11 rounded-[13px] text-[13px]",
} as const;

export function FirmLogo({
  firm,
  fallbackMonogram,
  size = "md",
  eager = true,
  className,
}: {
  firm?: Pick<PropFirmMeta, "id" | "name" | "monogram" | "accent"> | null;
  fallbackMonogram?: string;
  size?: "xs" | "sm" | "md" | "lg";
  eager?: boolean;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = firm ? (FIRM_LOGO_DATA_URI[firm.id] ?? FIRM_LOGO_SRC[firm.id]) : undefined;
  const showImage = Boolean(src && failedSrc !== src);
  const monogram = firm?.monogram ?? fallbackMonogram ?? "AC";

  return (
    <span
      className={cn(
        "relative grid shrink-0 place-items-center overflow-hidden border border-line bg-raised font-mono font-semibold tracking-tight text-ink select-none ring-1 ring-inset ring-black/[0.12] dark:ring-white/[0.08]",
        SIZE_STYLES[size],
        className,
      )}
      style={
        firm
          ? {
              borderColor: `${firm.accent}55`,
              backgroundColor: `${firm.accent}18`,
            }
          : undefined
      }
    >
      {showImage ? (
        <img
          src={src}
          alt={firm ? `${firm.name} logo` : ""}
          loading={eager ? "eager" : "lazy"}
          decoding={eager ? "sync" : "async"}
          draggable={false}
          onError={() => setFailedSrc(src ?? null)}
          className="h-full w-full object-cover"
        />
      ) : (
        monogram
      )}
    </span>
  );
}
