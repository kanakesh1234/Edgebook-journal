import type { AccountSessionClock, DrawdownMode, TrailingBasis } from "./types";
import { nyHhmm, todayKey } from "./format";
import { sessionDateOf } from "./tz";

/* ------------------------------------------------------------------ */
/*  Drawdown model — the ONE place the floor / cushion maths lives.    */
/*                                                                      */
/*  STATIC:   floor = startingBalance − maxDrawdown. Never moves.       */
/*  DYNAMIC:  floor = trailing peak − maxDrawdown. Only moves UP.       */
/*    EOD:    peak = highest end-of-session balance (CLOSED sessions).  */
/*    LIVE:   peak = highest balance, updated after every trade.        */
/*  Cushion = ruleBalance − floor (always, for every model).            */
/* ------------------------------------------------------------------ */

export interface DrawdownTrade {
  date: string; // YYYY-MM-DD (NY)
  pnl: number;
  entryTime?: string;
  exitTime?: string;
  createdAt?: number;
}

export interface DrawdownPayout {
  date: string; // YYYY-MM-DD (NY)
  amount: number;
}

export interface DrawdownInput {
  startingBalance: number;
  maxDrawdown: number;
  mode: DrawdownMode;
  /** Dynamic only. Absent = "live" (original behaviour). */
  basis?: TrailingBasis | null;
  /** Legacy EdgeBook lower-bound minimum floor (trailing floor never goes below this). */
  floor?: number | null;
  /** Prop-firm lock level (trailing floor stops moving UP once it reaches this level, e.g. start + $100). */
  lockLevel?: number | null;
  /** Opening P&L accrued prior to logging in EdgeBook. */
  priorPnl?: number | null;
  /** Current floor entered when joining an account mid-way ("Already trading"). */
  initialFloor?: number | null;
  /** Prop session boundary for EOD calculations ("calendar" | "futures" | "cfd"). */
  sessionClock?: AccountSessionClock;
  /** Recorded payouts ordered or unordered (applied from payout date onward). */
  payouts?: DrawdownPayout[];
  /** First payout locks trailing floor straight to `floor` (lock level). */
  payoutLocksFloor?: boolean;
  /** True for most firms; false for gross-profit firms (TradeDay Quick Pay Funded). */
  payoutsLowerDrawdownBalance?: boolean;
  trades: DrawdownTrade[];
  /** Today's session key; a session only counts for EOD once it is before this. */
  asOf?: string;
}

export interface DrawdownResult {
  /** Cash balance: startingBalance + priorPnl + netPnl − payouts. */
  currentEquity: number;
  /** Balance used against drawdown floor (equals currentEquity unless payoutsLowerDrawdownBalance is false). */
  ruleBalance: number;
  livePeak: number;
  eodPeak: number;
  trailingBasis: TrailingBasis | null;
  /** The peak the floor trails from (static: starting balance). */
  drawdownPeak: number;
  currentDrawdown: number;
  /** Current floor — the equity level that must not be breached. */
  threshold: number;
  /** ruleBalance − threshold. Negative/zero = breached. */
  cushion: number;
  /** max(0, cushion); 0 when no max drawdown is configured. */
  remaining: number;
  breached: boolean;
  /** 0..1 share of the drawdown allowance already spent. */
  budgetUsed: number;
  /** Worst live peak-to-trough decline seen. */
  maxObserved: number;
  /** True once a dynamic trailing floor has reached or locked at `floor`. */
  floorLocked: boolean;
  /** True when headroom is an upper-bound estimate (intraday trailing or missing initialFloor). */
  isEstimate: boolean;
}

export function localDateKey(): string {
  return todayKey();
}

export function currentSessionKey(clock: AccountSessionClock = "calendar"): string {
  return sessionDateOf(todayKey(), nyHhmm(), clock);
}

export function computeDrawdown(input: DrawdownInput): DrawdownResult {
  const start = input.startingBalance;
  const prior = input.priorPnl ?? 0;
  const maxDD = input.maxDrawdown > 0 ? input.maxDrawdown : 0;
  const clock: AccountSessionClock = input.sessionClock ?? "calendar";
  const asOf = input.asOf ?? currentSessionKey(clock);
  const payoutsLowerBalance = input.payoutsLowerDrawdownBalance !== false;

  const sortedPayouts = [...(input.payouts ?? [])]
    .filter((p) => p.amount > 0 && p.date)
    .sort((a, b) => a.date.localeCompare(b.date));

  // Normalize each trade to its prop session date, keeping chronological order.
  type Event =
    | { kind: "trade"; session: string; order: number; pnl: number }
    | { kind: "payout"; session: string; order: number; amount: number };

  const events: Event[] = [];
  const sortedTrades = [...input.trades].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.createdAt ?? 0) - (b.createdAt ?? 0),
  );
  sortedTrades.forEach((t, idx) => {
    const sDate = sessionDateOf(t.date, t.exitTime ?? t.entryTime, clock);
    events.push({ kind: "trade", session: sDate, order: idx, pnl: t.pnl });
  });
  sortedPayouts.forEach((p, idx) => {
    // Payouts take effect from their recorded date onward (after any trades on the same session day).
    events.push({ kind: "payout", session: p.date, order: 100_000 + idx, amount: p.amount });
  });
  events.sort((a, b) => a.session.localeCompare(b.session) || a.order - b.order);

  const openingBalance = start + prior;
  // If user joined an already-trading account and supplied its current floor, derive exact initial peak.
  const derivedInitialPeak =
    input.initialFloor != null && maxDD > 0
      ? Math.max(openingBalance, input.initialFloor + maxDD)
      : openingBalance;

  let cashEquity = openingBalance;
  let ruleEquity = openingBalance;
  let livePeak = derivedInitialPeak;
  let eodPeak = derivedInitialPeak;
  let maxObserved = 0;
  let payoutOccurred = false;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    if (ev.kind === "trade") {
      cashEquity += ev.pnl;
      ruleEquity += ev.pnl;
      livePeak = Math.max(livePeak, ruleEquity);
      maxObserved = Math.max(maxObserved, livePeak - ruleEquity);
    } else {
      payoutOccurred = true;
      cashEquity -= ev.amount;
      if (payoutsLowerBalance) {
        ruleEquity -= ev.amount;
      }
    }

    const next = events[i + 1];
    const lastOfSession = !next || next.session !== ev.session;
    // EOD peak only advances once a session has closed (< asOf).
    if (lastOfSession && ev.session < asOf) {
      eodPeak = Math.max(eodPeak, ruleEquity);
    }
  }

  const dynamic = input.mode === "dynamic";
  const trailingBasis: TrailingBasis | null = dynamic ? (input.basis ?? "live") : null;
  const drawdownPeak = !dynamic ? start : trailingBasis === "eod" ? eodPeak : livePeak;

  const lowerFloor = input.floor ?? null;
  const lockLevel = input.lockLevel ?? null;
  let threshold: number;

  if (!dynamic) {
    threshold = start - maxDD;
  } else {
    let rawFloor = drawdownPeak - maxDD;
    if (lockLevel != null) {
      rawFloor =
        payoutOccurred && input.payoutLocksFloor
          ? Math.max(Math.min(rawFloor, lockLevel), lockLevel)
          : Math.min(rawFloor, lockLevel);
    }
    threshold = lowerFloor != null ? Math.max(lowerFloor, rawFloor) : rawFloor;
  }

  const floorLocked =
    dynamic &&
    lockLevel != null &&
    (threshold >= lockLevel - 1e-9 || (payoutOccurred && Boolean(input.payoutLocksFloor)));

  const cushion = ruleEquity - threshold;
  const active = maxDD > 0;
  const isEstimate =
    (dynamic && trailingBasis === "live") ||
    (dynamic && prior !== 0 && input.initialFloor == null);

  return {
    currentEquity: cashEquity,
    ruleBalance: ruleEquity,
    livePeak,
    eodPeak,
    trailingBasis,
    drawdownPeak,
    currentDrawdown: Math.max(0, drawdownPeak - ruleEquity),
    threshold,
    cushion,
    remaining: active ? Math.max(0, cushion) : 0,
    breached: active && cushion <= 0,
    budgetUsed: active ? Math.min(1, Math.max(0, 1 - cushion / maxDD)) : 0,
    maxObserved,
    floorLocked,
    isEstimate,
  };
}
