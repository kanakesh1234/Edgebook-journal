"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  computePortfolioEconomics,
  type SessionEconomicsRow,
} from "@/lib/backtesting/firm-analytics";
import { saveBacktestSession, type PersistedSession } from "@/lib/backtesting/persistence";
import { firmMetaById } from "@/lib/prop-presets";
import { FirmLogo } from "@/components/lab/firm-logo";
import { btnPrimary } from "@/components/lab/lab-ui";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

function KpiBox({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "gold" | "good" | "bad";
}) {
  return (
    <div className="rounded-[16px] border border-line-soft bg-surface/65 p-4">
      <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-faint">
        {label}
      </span>
      <p
        className={cn(
          "mt-1.5 text-[20px] font-semibold tracking-tight tabular-nums",
          tone === "gold"
            ? "text-gold"
            : tone === "good"
              ? "text-profit"
              : tone === "bad"
                ? "text-loss"
                : "text-ink",
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[11.5px] text-muted">{sub}</p>}
    </div>
  );
}

function fmtRatio(mult: number | null): string {
  if (mult == null) return "—";
  return `1 : ${mult.toFixed(2)}`;
}

/* ================================================================== */
/*  Tab 2: Account Purchase Tracker, Payouts & Spend-to-Gain ROI       */
/* ================================================================== */

export function PayoutsRoiView({
  sessions,
  onReload,
  onNewSession,
}: {
  sessions: PersistedSession[];
  onReload: () => Promise<void>;
  onNewSession: () => void;
}) {
  const econ = useMemo(() => computePortfolioEconomics(sessions), [sessions]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [evalInput, setEvalInput] = useState("");
  const [actInput, setActInput] = useState("");
  const [resetsInput, setResetsInput] = useState("");
  const [saving, setSaving] = useState(false);

  const startEdit = (row: SessionEconomicsRow) => {
    setEditingId(row.sessionId);
    setEvalInput(String(row.evalCostUsd));
    setActInput(String(row.activationCostUsd));
    setResetsInput(String(row.resetsCount));
  };

  const handleSaveCost = async (sessionId: string) => {
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;
    setSaving(true);
    try {
      const nextEval = Number(evalInput);
      const nextAct = Number(actInput);
      const nextResets = Math.max(0, Math.floor(Number(resetsInput) || 0));
      await saveBacktestSession({
        ...target,
        config: {
          ...target.config,
          purchaseCostUsd: Number.isFinite(nextEval) && nextEval >= 0 ? nextEval : 0,
          activationFeeUsd: Number.isFinite(nextAct) && nextAct >= 0 ? nextAct : 0,
          resetsCount: nextResets,
        },
      });
      await onReload();
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  if (econ.totalPropAccounts === 0) {
    return (
      <div className="rounded-[20px] border border-line bg-surface/65 p-10 text-center">
        <h2 className="text-[18px] font-semibold text-ink">No prop accounts tested yet</h2>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] text-muted">
          Create a prop firm backtest session to track your evaluation purchase costs, resets,
          funded payouts, and Spend-to-Gain ROI.
        </p>
        <button type="button" onClick={onNewSession} className={cn(btnPrimary, "mt-5 px-6")}>
          New Prop Session
        </button>
      </div>
    );
  }

  const maxBar = Math.max(
    1,
    ...econ.byFirm.map((f) => Math.max(f.spentUsd, f.netPayoutsUsd)),
  );

  return (
    <div className="space-y-5">
      {/* Portfolio Economics KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiBox
          label="Total Spent"
          value={formatMoney(econ.totalSpentUsd)}
          sub={`${econ.totalPropAccounts} eval${econ.totalPropAccounts === 1 ? "" : "s"}${
            econ.totalAttemptsWithResets > econ.totalPropAccounts
              ? ` · ${econ.totalAttemptsWithResets - econ.totalPropAccounts} reset${
                  econ.totalAttemptsWithResets - econ.totalPropAccounts === 1 ? "" : "s"
                }`
              : ""
          }`}
        />
        <KpiBox
          label="Net Payouts"
          value={formatMoney(econ.totalNetPayoutsUsd)}
          sub={
            econ.totalGrossPayoutsUsd > 0
              ? `Gross ${formatMoney(econ.totalGrossPayoutsUsd)} (−${formatMoney(econ.totalFirmSplitPaidUsd)} split)`
              : "No withdrawals yet"
          }
          tone={econ.totalNetPayoutsUsd > 0 ? "gold" : "neutral"}
        />
        <KpiBox
          label="Net Gain"
          value={`${econ.netGainAfterSpendUsd >= 0 ? "+" : "−"}${formatMoney(Math.abs(econ.netGainAfterSpendUsd))}`}
          sub="Payouts minus spend"
          tone={econ.netGainAfterSpendUsd > 0 ? "good" : econ.netGainAfterSpendUsd < 0 ? "bad" : "neutral"}
        />
        <KpiBox
          label="Spend-to-Gain"
          value={fmtRatio(econ.spendToGainMultiple)}
          sub={
            econ.roiPct != null
              ? `${econ.roiPct >= 0 ? "+" : ""}${Math.round(econ.roiPct)}% net ROI`
              : "Add eval spend"
          }
          tone={econ.spendToGainMultiple != null && econ.spendToGainMultiple >= 1 ? "gold" : "neutral"}
        />
        <KpiBox
          label="Pass / Funded"
          value={`${Math.round(econ.passRatePct)}%`}
          sub={`${econ.fundedCount} funded · ${econ.breachedCount} failed`}
        />
      </div>

      {/* Spend vs Gain by Firm */}
      {econ.byFirm.length > 0 && (
        <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15.5px] font-semibold tracking-tight text-ink">
                Spend vs Net Payouts by Firm
              </h2>
              <p className="mt-0.5 text-[12.5px] text-muted">
                Every dollar spent on evaluations &amp; resets compared against net funded payouts.
              </p>
            </div>
            <div className="flex items-center gap-4 text-[11.5px] text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-white/40 in-[data-theme='light']:bg-black/35" />
                Spent
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-gold" />
                Net Payouts
              </span>
            </div>
          </div>

          <div className="mt-4 space-y-3.5">
            {econ.byFirm.map((f) => {
              const meta = firmMetaById(f.firmId);
              const spentW = Math.round((f.spentUsd / maxBar) * 100);
              const gainW = Math.round((f.netPayoutsUsd / maxBar) * 100);
              return (
                <div
                  key={f.firmId}
                  className="rounded-[14px] border border-line-soft bg-white/[0.02] p-3.5 in-[data-theme='light']:bg-black/[0.02]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <FirmLogo firm={meta} fallbackMonogram="PF" size="xs" />
                      <span className="text-[13.5px] font-semibold text-ink">{f.firmName}</span>
                      <span className="text-[12px] text-faint">
                        {f.accounts} acct{f.accounts === 1 ? "" : "s"} · {f.funded} funded
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-[12.5px] tabular-nums">
                      <span className="text-muted">
                        Spent <b className="text-ink">{formatMoney(f.spentUsd)}</b>
                      </span>
                      <span className="text-muted">
                        Payouts <b className="text-gold">{formatMoney(f.netPayoutsUsd)}</b>
                      </span>
                      <span className="rounded-full border border-gold/25 bg-gold/[0.08] px-2.5 py-0.5 text-[11.5px] font-semibold text-gold">
                        {fmtRatio(f.spendToGainMultiple)}
                      </span>
                    </div>
                  </div>
                  <div className="mt-2.5 space-y-1.5">
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06] in-[data-theme='light']:bg-black/[0.06]">
                      <div
                        className="h-full rounded-full bg-white/45 in-[data-theme='light']:bg-black/35"
                        style={{ width: `${spentW}%` }}
                      />
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06] in-[data-theme='light']:bg-black/[0.06]">
                      <div
                        className="h-full rounded-full bg-gold"
                        style={{ width: `${gainW}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Account Purchase & Payout Ledger */}
      <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15.5px] font-semibold tracking-tight text-ink">
              Account Purchases &amp; Payouts
            </h2>
            <p className="mt-0.5 text-[12.5px] text-muted">
              Official firm fees prefilled from catalog; adjust discount/promo prices or resets inline.
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-[12.5px] tabular-nums">
            <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-faint">
              <tr>
                <th className="py-2 pr-3 font-medium">Account</th>
                <th className="py-2 pr-3 font-medium">Stage</th>
                <th className="py-2 pr-3 font-medium text-right">Purchase / Resets</th>
                <th className="py-2 pr-3 font-medium text-right">Funded Payouts</th>
                <th className="py-2 pr-3 font-medium text-right">Net Gain</th>
                <th className="py-2 pr-3 font-medium text-right">Spend : Gain</th>
                <th className="py-2 font-medium text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {econ.rows.map((r) => {
                const isEditing = editingId === r.sessionId;
                return (
                  <tr key={r.sessionId} className="align-middle">
                    <td className="py-3 pr-3">
                      <Link
                        href={`/backtesting/detail?id=${r.sessionId}`}
                        className="font-semibold text-ink hover:text-gold"
                      >
                        {r.sessionName}
                      </Link>
                      <div className="mt-0.5 text-[11.5px] text-muted">
                        {r.firmName} · {r.planName} · {r.sizeLabel}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                          r.stage === "funded" || r.status === "passed"
                            ? "border border-gold/30 bg-gold/[0.10] text-gold"
                            : r.status === "failed" || r.status === "breached"
                              ? "border border-loss/30 bg-loss/[0.08] text-loss"
                              : "border border-line bg-white/[0.04] text-muted in-[data-theme='light']:bg-black/[0.04]",
                        )}
                      >
                        {r.stage === "funded"
                          ? "Funded"
                          : r.status === "passed"
                            ? "Eval Passed"
                            : r.status === "failed" || r.status === "breached"
                              ? "Breached"
                              : "Evaluation"}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1.5">
                          <label className="text-[10.5px] text-faint">
                            Eval $
                            <input
                              type="number"
                              min={0}
                              value={evalInput}
                              onChange={(e) => setEvalInput(e.target.value)}
                              className="ml-1 h-7 w-16 rounded-lg border border-line bg-white/[0.05] px-1.5 text-right text-ink outline-none focus:border-gold in-[data-theme='light']:bg-black/[0.04]"
                            />
                          </label>
                          <label className="text-[10.5px] text-faint">
                            Act $
                            <input
                              type="number"
                              min={0}
                              value={actInput}
                              onChange={(e) => setActInput(e.target.value)}
                              className="ml-1 h-7 w-14 rounded-lg border border-line bg-white/[0.05] px-1.5 text-right text-ink outline-none focus:border-gold in-[data-theme='light']:bg-black/[0.04]"
                            />
                          </label>
                          <label className="text-[10.5px] text-faint">
                            Resets
                            <input
                              type="number"
                              min={0}
                              value={resetsInput}
                              onChange={(e) => setResetsInput(e.target.value)}
                              className="ml-1 h-7 w-12 rounded-lg border border-line bg-white/[0.05] px-1.5 text-right text-ink outline-none focus:border-gold in-[data-theme='light']:bg-black/[0.04]"
                            />
                          </label>
                        </div>
                      ) : (
                        <div>
                          <span className="font-medium text-ink">
                            {formatMoney(r.totalSpentUsd)}
                          </span>
                          <div className="text-[11px] text-faint">
                            Eval {formatMoney(r.evalCostUsd)}
                            {r.activationCostUsd > 0 ? ` + Act ${formatMoney(r.activationCostUsd)}` : ""}
                            {r.resetsCount > 0 ? ` + ${r.resetsCount}r` : ""}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-3 text-right">
                      <span className={cn("font-semibold", r.netPayoutsUsd > 0 ? "text-gold" : "text-ink")}>
                        {formatMoney(r.netPayoutsUsd)}
                      </span>
                      <div className="text-[11px] text-faint">
                        {r.payoutCount} payout{r.payoutCount === 1 ? "" : "s"}
                      </div>
                    </td>
                    <td
                      className={cn(
                        "py-3 pr-3 text-right font-semibold",
                        r.netGainAfterSpendUsd > 0
                          ? "text-profit"
                          : r.netGainAfterSpendUsd < 0
                            ? "text-loss"
                            : "text-ink",
                      )}
                    >
                      {r.netGainAfterSpendUsd >= 0 ? "+" : "−"}
                      {formatMoney(Math.abs(r.netGainAfterSpendUsd))}
                    </td>
                    <td className="py-3 pr-3 text-right font-semibold text-gold">
                      {fmtRatio(r.spendToGainMultiple)}
                    </td>
                    <td className="py-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSaveCost(r.sessionId)}
                            className="rounded-full bg-gold-strong px-2.5 py-1 text-[11px] font-semibold text-on-gold"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded-full border border-line px-2.5 py-1 text-[11px] text-muted hover:text-ink"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => startEdit(r)}
                          className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted hover:border-gold/40 hover:text-ink"
                        >
                          Edit cost
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
