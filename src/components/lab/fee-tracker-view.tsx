"use client";

import { useMemo, useRef, useState } from "react";
import { useApp } from "@/lib/store";
import type { FeeEntryKind, FeeLedgerEntry } from "@/lib/types";
import {
  FEE_KIND_LABELS,
  computeFeeLedgerSummary,
  computeUpcomingRenewals,
  exportFeeLedgerCsv,
  renewalStatusLabel,
  type FeeChartPoint,
} from "@/lib/fee-ledger";
import { formatMoney, formatSignedMoney, todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { EmptyState, pnlClass } from "@/components/ui/misc";
import { toast } from "@/components/ui/toast";
import {
  CheckIcon,
  ChevronDownIcon,
  DownloadIcon,
  PencilIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from "@/components/ui/icons";
import { MenuItem, Popover, SearchField, StatusPill, btn, btnPrimary } from "./lab-ui";
import { fmtDay } from "./lab-model";

type AccountFilter = "all" | "funded" | "evaluation" | "failed";

export function FeeTrackerView({
  onAddEntry,
  onEditEntry,
}: {
  onAddEntry: (kind?: FeeEntryKind, challengeId?: string | null) => void;
  onEditEntry: (entry: FeeLedgerEntry) => void;
}) {
  const settings = useApp((s) => s.settings);
  const challenges = useMemo(() => settings.challenges ?? [], [settings.challenges]);
  const ledger = useMemo(() => settings.feeLedger ?? [], [settings.feeLedger]);
  const dismissedRenewals = useMemo(
    () => settings.dismissedRenewals ?? {},
    [settings.dismissedRenewals],
  );
  const currency = settings.currency;

  const summary = useMemo(
    () => computeFeeLedgerSummary(ledger, challenges),
    [ledger, challenges],
  );
  const renewals = useMemo(
    () => computeUpcomingRenewals(challenges, ledger, dismissedRenewals, todayKey()),
    [challenges, ledger, dismissedRenewals],
  );

  const [accountFilter, setAccountFilter] = useState<AccountFilter>("all");
  const [kindFilter, setKindFilter] = useState<"all" | FeeEntryKind>("all");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const challengeMap = useMemo(() => new Map(challenges.map((c) => [c.id, c])), [challenges]);

  const filteredAccounts = useMemo(() => {
    return summary.byAccount.filter((row) => {
      if (accountFilter === "all") return row.spent > 0 || row.paidOut > 0 || row.challenge.accountStatus !== "archived";
      if (accountFilter === "funded") return (row.challenge.accountKind ?? "evaluation") === "funded";
      if (accountFilter === "evaluation") return (row.challenge.accountKind ?? "evaluation") === "evaluation";
      return row.challenge.accountStatus === "failed";
    });
  }, [summary.byAccount, accountFilter]);

  const filteredLedger = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...ledger]
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
      .filter((e) => {
        if (kindFilter !== "all" && e.kind !== kindFilter) return false;
        if (!q) return true;
        const ch = e.challengeId ? challengeMap.get(e.challengeId) : undefined;
        const hay = [FEE_KIND_LABELS[e.kind], ch?.name, e.firmName, ch?.firmName, e.note, e.date]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
  }, [ledger, kindFilter, query, challengeMap]);

  const handleExport = () => {
    const csv = exportFeeLedgerCsv(ledger, challenges, currency);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `edgebook-fee-tracker-${todayKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("CSV exported");
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Fee Tracker
          </h2>
          <p className="mt-1 text-[14.5px] text-muted">
            Every evaluation fee, reset, subscription, and payout across all prop firms.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={ledger.length === 0}
            onClick={handleExport}
            className={cn(btn, "h-10 rounded-full px-4")}
          >
            <DownloadIcon className="h-4 w-4" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onAddEntry();
            }}
            className={cn(btnPrimary, "h-10 rounded-full px-4")}
          >
            <PlusIcon className="h-4 w-4" />
            <span>Add entry</span>
          </button>
        </div>
      </header>

      {/* Prop Net Hero + Step Crossover Chart */}
      <section className="panel overflow-hidden p-5 sm:p-7" aria-label="Prop net summary">
        <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
          <div className="space-y-4 lg:col-span-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">
              Prop net · all firms
            </p>
            <p className={cn("kpi text-[42px] leading-none tabular-nums sm:text-[50px]", pnlClass(summary.propNet))}>
              {formatSignedMoney(summary.propNet, currency)}
            </p>

            <div className="space-y-1.5 border-t border-line-soft pt-3 text-[13.5px]">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-muted">
                  <span className="h-2 w-2 rounded-full bg-profit" />
                  Paid out
                </span>
                <span className="num font-semibold text-ink">{formatMoney(summary.paidOut, currency)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-muted">
                  <span className="h-2 w-2 rounded-full bg-muted" />
                  Spent
                </span>
                <span className="num font-semibold text-ink">{formatMoney(summary.spent, currency)}</span>
              </div>
            </div>

            {summary.roiMultiplier != null ? (
              <div className="rounded-[14px] border border-line bg-raised/70 px-3.5 py-2.5">
                <p className="text-[14px] text-ink">
                  <span className="num font-semibold text-profit">{summary.roiMultiplier.toFixed(2)}×</span>{" "}
                  <span className="text-muted">back on every $1 in fees</span>
                </p>
                {summary.aheadSinceDate && (
                  <p className="mt-1 text-[12px] text-faint">
                    Ahead since {fmtDay(summary.aheadSinceDate)}
                  </p>
                )}
              </div>
            ) : summary.roadToEven > 0 ? (
              <div className="rounded-[14px] border border-line bg-raised/70 px-3.5 py-2.5">
                <p className="text-[12px] font-medium text-faint">Road to even</p>
                <p className="mt-0.5 text-[13.5px] text-ink">
                  <span className="num font-semibold text-gold">
                    {formatMoney(summary.roadToEven, currency)}
                  </span>{" "}
                  <span className="text-muted">payout gets you even</span>
                </p>
              </div>
            ) : (
              <p className="text-[12.5px] text-faint">Log your first fee or payout to track prop ROI.</p>
            )}
          </div>

          <div className="lg:col-span-7">
            <FeeCrossoverChart series={summary.chartSeries} breakEvenDate={summary.breakEvenDate} currency={currency} />
          </div>
        </div>
      </section>

      {/* 4-Card Insights Strip */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Fee insights">
        <InsightTile
          label="Cost per funded account"
          value={
            summary.costPerFundedAccount != null
              ? formatMoney(summary.costPerFundedAccount, currency)
              : "—"
          }
          sub={
            summary.fundedCount > 0
              ? `Across ${summary.fundedCount} funded account${summary.fundedCount > 1 ? "s" : ""}`
              : "No funded account yet"
          }
        />
        <InsightTile
          label="Resets cost you"
          value={formatMoney(summary.resetsCost, currency)}
          sub={
            summary.resetsCount > 0
              ? `${summary.resetsCount} reset${summary.resetsCount > 1 ? "s" : ""} logged`
              : "Zero resets logged"
          }
        />
        <InsightTile
          label="Most spent at"
          value={summary.mostSpentFirm ? summary.mostSpentFirm.firmName : "—"}
          sub={
            summary.mostSpentFirm
              ? `${formatMoney(summary.mostSpentFirm.spent, currency)} in fees`
              : "No fees logged yet"
          }
        />
        <InsightTile
          label="Payouts, on average"
          value={summary.avgPayout != null ? formatMoney(summary.avgPayout, currency) : "—"}
          sub={
            summary.payoutCount > 0
              ? `${summary.payoutCount} payout${summary.payoutCount > 1 ? "s" : ""} recorded`
              : "Waiting for first payout"
          }
        />
      </section>

      {/* Upcoming Renewals */}
      {renewals.length > 0 && (
        <section className="space-y-3" aria-label="Upcoming renewals">
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">
              Renewing soon
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {renewals.map((r) => (
              <div
                key={r.challenge.id}
                className={cn(
                  "flex flex-wrap items-center justify-between gap-3 rounded-[16px] border p-4",
                  r.isDeadAccount
                    ? "border-loss/35 bg-loss/[0.05]"
                    : r.daysUntil <= 1
                      ? "border-gold/40 bg-gold/[0.07]"
                      : "border-line bg-surface",
                )}
              >
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold text-ink">{r.challenge.name}</p>
                  <p className={cn("mt-0.5 text-[12.5px]", r.isDeadAccount ? "text-loss" : "text-muted")}>
                    {renewalStatusLabel(r)} · {formatMoney(r.amount, currency)}/mo
                  </p>
                </div>

                <div className="flex items-center gap-1.5">
                  {!r.isDeadAccount && r.daysUntil <= 0 && (
                    <button
                      type="button"
                      onClick={() => void useApp.getState().confirmRenewal(r.challenge, r.nextDate)}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-gold-strong px-3 text-[12px] font-semibold text-on-gold hover:bg-gold-strong-hover active:scale-95"
                    >
                      <CheckIcon className="h-3.5 w-3.5" />
                      Renewed? Log {formatMoney(r.amount, currency)}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void useApp.getState().dismissRenewal(r.challenge.id, r.monthKey)}
                    className="h-8 rounded-full border border-line bg-raised px-2.5 text-[12px] text-muted hover:text-ink"
                  >
                    Not now
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void useApp.getState().saveChallenge({ ...r.challenge, renewalDisabled: true })
                    }
                    className="grid h-8 w-8 place-items-center rounded-full text-faint hover:bg-well hover:text-loss"
                    title="Stop asking for renewals on this account"
                    aria-label="Stop asking"
                  >
                    <XIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* By Account */}
      {challenges.length > 0 && (
        <section className="space-y-3" aria-label="By account">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-ink">By account</h3>
            <div className="flex flex-wrap gap-1">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "funded", label: "Funded" },
                  { id: "evaluation", label: "Evaluation" },
                  { id: "failed", label: "Failed" },
                ] as { id: AccountFilter; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setAccountFilter(f.id)}
                  className={cn(
                    "rounded-full border px-3.5 py-1 text-[12px] font-medium transition-colors",
                    accountFilter === f.id
                      ? "border-gold-strong bg-gold-strong text-on-gold"
                      : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filteredAccounts.map((row) => (
              <div
                key={row.challenge.id}
                className="flex flex-col justify-between rounded-[18px] border border-line bg-surface p-4 shadow-rest"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[14.5px] font-semibold text-ink">{row.challenge.name}</p>
                    <p className="text-[12px] text-faint">
                      {row.challenge.firmName ?? (row.challenge.accountKind === "funded" ? "Funded" : "Evaluation")}
                    </p>
                  </div>
                  <span className={cn("num text-[14px] font-semibold", pnlClass(row.net))}>
                    {formatSignedMoney(row.net, currency)}
                  </span>
                </div>

                <div className="mt-4 flex items-center justify-between border-t border-line-soft pt-3 text-[12px]">
                  <span className="text-muted">
                    Spent <strong className="num text-ink">{formatMoney(row.spent, currency)}</strong>
                  </span>
                  <span className="text-muted">
                    Paid out <strong className="num text-profit">{formatMoney(row.paidOut, currency)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => onAddEntry(row.challenge.accountKind === "funded" ? "payout" : "eval_fee", row.challenge.id)}
                    className="font-medium text-gold hover:underline"
                  >
                    + Log
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Ledger */}
      <section className="space-y-3" aria-label="Fee and payout ledger">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-[15px] font-semibold text-ink">Ledger</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-48 sm:w-56">
              <SearchField
                inputRef={searchRef}
                pill
                value={query}
                onChange={setQuery}
                placeholder="Search ledger"
              />
            </div>
            <Popover
              width={212}
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  aria-label="Filter by entry type"
                  aria-haspopup="menu"
                  aria-expanded={open}
                  onClick={toggle}
                  className={cn(
                    "inline-flex h-10 items-center gap-2 rounded-full border bg-raised px-4 text-[13px] font-medium transition-colors",
                    open || kindFilter !== "all"
                      ? "border-gold/55 text-gold-deep dark:text-gold"
                      : "border-line text-ink hover:border-line-strong",
                  )}
                >
                  <span>{kindFilter === "all" ? "All types" : FEE_KIND_LABELS[kindFilter]}</span>
                  <ChevronDownIcon className={cn("h-3.5 w-3.5 text-faint transition-transform", open && "rotate-180")} />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuItem
                    checked={kindFilter === "all"}
                    onClick={() => {
                      setKindFilter("all");
                      close();
                    }}
                  >
                    All types
                  </MenuItem>
                  {(Object.keys(FEE_KIND_LABELS) as FeeEntryKind[]).map((k) => (
                    <MenuItem
                      key={k}
                      checked={kindFilter === k}
                      onClick={() => {
                        setKindFilter(k);
                        close();
                      }}
                    >
                      {FEE_KIND_LABELS[k]}
                    </MenuItem>
                  ))}
                </>
              )}
            </Popover>
          </div>
        </div>

        {filteredLedger.length === 0 ? (
          <EmptyState
            className="py-12"
            title={ledger.length === 0 ? "No fees or payouts yet" : "No matching entries"}
            body={
              ledger.length === 0
                ? "Track what you spend on evaluations and resets alongside every payout so you always know your true prop net."
                : "Try clearing the search or type filter."
            }
            action={
              ledger.length === 0 ? (
                <button type="button" onClick={() => onAddEntry()} className={btnPrimary}>
                  <PlusIcon className="h-4 w-4" />
                  Add first entry
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="lb-group">
            {filteredLedger.map((entry) => {
              const ch = entry.challengeId ? challengeMap.get(entry.challengeId) : undefined;
              const isCredit = entry.kind === "payout" || entry.kind === "other_refund";
              const signed = isCredit ? entry.amount : -entry.amount;

              return (
                <div key={entry.id} className="lb-row group justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        tone={
                          entry.kind === "payout"
                            ? "profit"
                            : entry.kind === "reset"
                              ? "loss"
                              : "neutral"
                        }
                      >
                        {FEE_KIND_LABELS[entry.kind]}
                      </StatusPill>
                      <span className="truncate text-[14px] font-medium text-ink">
                        {ch?.name ?? entry.firmName ?? "Firm-level"}
                      </span>
                      {entry.autoSource === "renewal" && (
                        <span className="text-[11px] text-faint">Auto · renewal</span>
                      )}
                    </div>
                    <p className="mt-1 truncate text-[12px] text-faint">
                      {fmtDay(entry.date)}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={cn(
                        "num text-[14.5px] font-semibold",
                        entry.kind === "payout" ? "text-profit" : isCredit ? "text-ink" : "text-muted",
                      )}
                    >
                      {formatSignedMoney(signed, currency)}
                    </span>
                    <div className="flex items-center gap-1 opacity-80 transition-opacity group-hover:opacity-100">
                      <button
                        type="button"
                        aria-label="Edit entry"
                        onClick={() => onEditEntry(entry)}
                        className="grid h-8 w-8 place-items-center rounded-lg text-faint hover:bg-well hover:text-ink"
                      >
                        <PencilIcon className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete entry"
                        onClick={() => {
                          void useApp.getState().deleteFeeEntry(entry.id);
                          toast.info("Ledger entry deleted");
                        }}
                        className="grid h-8 w-8 place-items-center rounded-lg text-faint hover:bg-loss/10 hover:text-loss"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

function InsightTile({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-[18px] border border-line bg-surface p-4 shadow-rest">
      <p className="text-[12px] font-medium text-faint">{label}</p>
      <p className="num mt-1.5 truncate text-[20px] font-semibold tracking-[-0.015em] text-ink">
        {value}
      </p>
      <p className="mt-1 truncate text-[11.5px] text-muted">{sub}</p>
    </div>
  );
}

function FeeCrossoverChart({
  series,
  breakEvenDate,
  currency,
}: {
  series: FeeChartPoint[];
  breakEvenDate: string | null;
  currency: Parameters<typeof formatMoney>[1];
}) {
  if (series.length === 0) {
    return (
      <div className="grid h-[180px] place-items-center rounded-[16px] border border-dashed border-line-strong bg-canvas/50 p-4 text-center">
        <p className="max-w-xs text-[13px] text-faint">
          Cumulative payouts vs fees will plot here once you log your first fee or payout.
        </p>
      </div>
    );
  }

  const w = 520;
  const h = 180;
  const padL = 12;
  const padR = 16;
  const padT = 24;
  const padB = 26;

  const maxY = Math.max(
    100,
    ...series.map((p) => Math.max(p.paidOut, p.spent)),
  );
  const xAt = (i: number) =>
    series.length === 1
      ? padL + (w - padL - padR) / 2
      : padL + (i / (series.length - 1)) * (w - padL - padR);
  const yAt = (v: number) => h - padB - (v / maxY) * (h - padT - padB);

  const buildStepPath = (getter: (p: FeeChartPoint) => number) => {
    if (series.length === 1) {
      const y = yAt(getter(series[0]!));
      return `M ${padL} ${y} L ${w - padR} ${y}`;
    }
    let d = `M ${xAt(0)} ${yAt(getter(series[0]!))}`;
    for (let i = 1; i < series.length; i++) {
      const x = xAt(i);
      const prevY = yAt(getter(series[i - 1]!));
      const curY = yAt(getter(series[i]!));
      d += ` L ${x} ${prevY} L ${x} ${curY}`;
    }
    return d;
  };

  const paidPath = buildStepPath((p) => p.paidOut);
  const spentPath = buildStepPath((p) => p.spent);
  const evenIdx = breakEvenDate ? series.findIndex((p) => p.date === breakEvenDate) : -1;

  return (
    <div className="rounded-[16px] border border-line-soft bg-canvas/45 p-3">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-[175px] w-full overflow-visible" role="img" aria-label="Cumulative payouts vs fees">
        {/* Horizontal reference lines */}
        {[0, 0.5, 1].map((f) => {
          const y = yAt(maxY * f);
          return (
            <g key={f}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--line-soft)" strokeDasharray="3 4" />
              <text x={padL} y={y - 4} fill="var(--faint)" fontSize="10" fontFamily="var(--font-mono)">
                {formatMoney(Math.round(maxY * f), currency, { compact: true })}
              </text>
            </g>
          );
        })}

        <path d={spentPath} fill="none" stroke="var(--muted)" strokeWidth="2" strokeOpacity="0.7" />
        <path d={paidPath} fill="none" stroke="var(--profit)" strokeWidth="2.4" />

        {evenIdx >= 0 && (
          <g>
            <line
              x1={xAt(evenIdx)}
              y1={padT}
              x2={xAt(evenIdx)}
              y2={h - padB}
              stroke="var(--gold)"
              strokeDasharray="3 3"
              strokeOpacity="0.7"
            />
            <circle
              cx={xAt(evenIdx)}
              cy={yAt(series[evenIdx]!.paidOut)}
              r="4.5"
              fill="var(--canvas)"
              stroke="var(--profit)"
              strokeWidth="2.2"
            />
            <text
              x={Math.min(w - 110, Math.max(padL, xAt(evenIdx) - 36))}
              y={14}
              fill="var(--ink)"
              fontSize="10.5"
              fontWeight="600"
            >
              Even · {fmtDay(series[evenIdx]!.date)}
            </text>
          </g>
        )}

        {/* End dots */}
        <circle
          cx={xAt(series.length - 1)}
          cy={yAt(series[series.length - 1]!.spent)}
          r="3"
          fill="var(--muted)"
        />
        <circle
          cx={xAt(series.length - 1)}
          cy={yAt(series[series.length - 1]!.paidOut)}
          r="3.5"
          fill="var(--profit)"
        />
      </svg>
    </div>
  );
}
