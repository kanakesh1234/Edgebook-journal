import type { FirmPayoutConfigDef } from "../types";
import { VEST_MARKETS_CONFIG } from "./vest-markets";
import { MYFUNDEDPERPS_CONFIG } from "./myfundedperps";
import { TRADEIFY_PERPS_CONFIG } from "./tradeify-perps";
import { LUCID_TRADING_CONFIG } from "./lucid-trading";
import { FUNDINGPIPS_CONFIG } from "./fundingpips";

const FIRM_CONFIGS: Record<string, FirmPayoutConfigDef> = {
  "vest-markets": VEST_MARKETS_CONFIG,
  myfundedperps: MYFUNDEDPERPS_CONFIG,
  "tradeify-perps": TRADEIFY_PERPS_CONFIG,
  "lucid-trading": LUCID_TRADING_CONFIG,
  fundingpips: FUNDINGPIPS_CONFIG,
};

/**
 * Look up a verified payout config strictly by the session's firmId.
 * Returns null if the firm isn't verified yet — never borrows another firm's rules.
 */
export function getFirmPayoutConfig(firmId: string | null | undefined): FirmPayoutConfigDef | null {
  if (!firmId) return null;
  const key = firmId.toLowerCase().trim();
  return FIRM_CONFIGS[key] ?? null;
}

export function listVerifiedFirmIds(): string[] {
  return Object.keys(FIRM_CONFIGS);
}
