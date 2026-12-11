"use client";

import { useEffect, useState } from "react";

export type LrPalette = "cobalt" | "champagne" | "indigo";

/**
 * Default winning palette (updated after Phase 1 live 3-palette comparison).
 * Can be temporarily overridden via `?lr_palette=cobalt|champagne|indigo` and `?lr_gray=1`
 * for live side-by-side palette & grayscale testing without touching production UI.
 */
export const DEFAULT_LR_PALETTE: LrPalette = "cobalt";

export function usePaletteOverride(): { palette: LrPalette; grayscale: boolean } {
  const [palette, setPalette] = useState<LrPalette>(DEFAULT_LR_PALETTE);
  const [grayscale, setGrayscale] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sync = () => {
      const sp = new URLSearchParams(window.location.search);
      const qPal = sp.get("lr_palette");
      const lsPal = window.localStorage.getItem("edgebook:lr-palette");
      const candidate = qPal ?? lsPal;
      if (candidate === "cobalt" || candidate === "champagne" || candidate === "indigo") {
        setPalette(candidate);
      } else {
        setPalette(DEFAULT_LR_PALETTE);
      }
      setGrayscale(sp.get("lr_gray") === "1" || window.localStorage.getItem("edgebook:lr-gray") === "1");
    };
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("lr:palette-change", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("lr:palette-change", sync);
    };
  }, []);

  return { palette, grayscale };
}
