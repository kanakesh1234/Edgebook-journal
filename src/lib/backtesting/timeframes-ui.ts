import type { Timeframe } from "./types";

export const QUICK_TF: Timeframe[] = ["30s", "1m", "3m", "5m", "15m", "1h", "4h"];

export const TF_GROUPS: Array<{ title: string; items: Timeframe[] }> = [
  { title: "Seconds", items: ["1s", "5s", "10s", "15s", "30s"] },
  { title: "Minutes", items: ["1m", "2m", "3m", "5m", "10m", "15m", "30m"] },
  { title: "Hours", items: ["1h", "2h", "4h"] },
  { title: "Days", items: ["1D"] },
];

export const tfName = (tf: string): string =>
  ({ "1h": "1 hour", "2h": "2 hours", "4h": "4 hours", "1D": "1 day" } as Record<string, string>)[tf] ??
  tf.replace(/^(\d+)s$/, "$1 second").replace(/^(\d+)m$/, "$1 minute");
