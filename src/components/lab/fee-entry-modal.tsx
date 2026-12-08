"use client";

import { useEffect, useMemo, useState } from "react";
import { useApp, persistFailedSince } from "@/lib/store";
import type { Challenge, FeeEntryKind, FeeLedgerEntry } from "@/lib/types";
import { FEE_KIND_LABELS } from "@/lib/fee-ledger";
import { todayKey } from "@/lib/format";
import { uid } from "@/lib/utils";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

const KINDS: FeeEntryKind[] = [
  "eval_fee",
  "reset",
  "activation",
  "subscription",
  "payout",
  "other_refund",
];

function payoutDateHint(firmName?: string): string {
  const f = (firmName ?? "").toLowerCase();
  if (f.includes("alpha futures") || f.includes("topstep")) return "Record under the day you requested the payout.";
  if (f.includes("myfundedfutures") || f.includes("lucid") || f.includes("tradeday")) {
    return "Record under the day the payout was approved.";
  }
  if (f.includes("bulenox")) return "Record under the day the payout period completed.";
  return "Record under the day the payout was requested.";
}

export function FeeEntryModal({
  open,
  editing,
  presetKind,
  presetChallengeId,
  onClose,
}: {
  open: boolean;
  editing: FeeLedgerEntry | null;
  presetKind?: FeeEntryKind;
  presetChallengeId?: string | null;
  onClose: () => void;
}) {
  const settings = useApp((s) => s.settings);
  const challenges = useMemo(() => settings.challenges ?? [], [settings.challenges]);

  const [kind, setKind] = useState<FeeEntryKind>("eval_fee");
  const [challengeId, setChallengeId] = useState<string>("");
  const [firmName, setFirmName] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayKey());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editing) {
      setKind(editing.kind);
      setChallengeId(editing.challengeId ?? "");
      setFirmName(editing.firmName ?? "");
      setAmount(String(editing.amount));
      setDate(editing.date);
      setNote(editing.note ?? "");
    } else {
      setKind(presetKind ?? "eval_fee");
      const cid = presetChallengeId ?? settings.primaryChallengeId ?? challenges[0]?.id ?? "";
      setChallengeId(cid);
      const ch = challenges.find((c) => c.id === cid);
      setFirmName(ch?.firmName ?? "");
      setAmount(
        presetKind === "subscription" && ch?.billingAmount ? String(ch.billingAmount) : "",
      );
      setDate(todayKey());
      setNote("");
    }
    setSaving(false);
    setError(null);
  }, [open, editing, presetKind, presetChallengeId, settings.primaryChallengeId, challenges]);

  const selectedChallenge: Challenge | undefined = challenges.find((c) => c.id === challengeId);

  const handleAccountChange = (nextId: string) => {
    setChallengeId(nextId);
    const ch = challenges.find((c) => c.id === nextId);
    if (ch?.firmName) setFirmName(ch.firmName);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) {
      setError("Enter a valid positive amount.");
      return;
    }
    if (!date) {
      setError("Pick a date (America/New_York).");
      return;
    }

    const now = Date.now();
    const entry: FeeLedgerEntry = {
      id: editing?.id ?? uid(`fee_${now.toString(36)}`),
      kind,
      amount: Math.round(num * 100) / 100,
      date,
      challengeId: challengeId || null,
      firmName: firmName.trim() || selectedChallenge?.firmName || undefined,
      note: note.trim() || undefined,
      autoSource: editing?.autoSource ?? "manual",
      createdAt: editing?.createdAt ?? now,
      updatedAt: now,
    };

    setSaving(true);
    setError(null);
    const t0 = Date.now();
    try {
      await useApp.getState().saveFeeEntry(entry);
      if (!persistFailedSince(t0)) {
        toast.success(
          editing ? "Ledger entry updated" : `${FEE_KIND_LABELS[kind]} recorded`,
        );
      }
      onClose();
    } catch {
      setError("Could not save entry. Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} size="md" label={editing ? "Edit fee entry" : "Add fee or payout"}>
      <form onSubmit={(e) => void submit(e)} className="space-y-5 p-5 sm:p-6">
        <header>
          <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
            {editing ? "Edit entry" : "New ledger entry"}
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            Log evaluation fees, resets, subscriptions, refunds, or payouts.
          </p>
        </header>

        <div className="space-y-1.5">
          <p className="text-[12.5px] font-medium text-muted">Entry type</p>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Entry type">
            {KINDS.map((k) => {
              const active = kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                    active
                      ? k === "payout"
                        ? "border-profit/45 bg-profit/[0.12] text-profit"
                        : "border-gold/45 bg-gold/[0.14] text-ink"
                      : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {FEE_KIND_LABELS[k]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Amount" htmlFor="fee-amount">
            <TextInput
              id="fee-amount"
              autoFocus
              inputMode="decimal"
              className="tabular"
              placeholder="e.g. 150"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            />
          </Field>
          <Field label="Date (NY)" htmlFor="fee-date">
            <TextInput
              id="fee-date"
              type="date"
              max={todayKey()}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="fee-account" className="block text-[13px] font-medium text-ink">
              Account
            </label>
            <select
              id="fee-account"
              value={challengeId}
              onChange={(e) => handleAccountChange(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-control border border-line bg-raised px-3 text-[14px] text-ink focus:border-gold/60 focus:outline-none"
            >
              <option value="">No account (firm-level)</option>
              {challenges.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <Field label="Prop firm" hint="optional" htmlFor="fee-firm">
            <TextInput
              id="fee-firm"
              placeholder="e.g. Topstep"
              value={firmName}
              onChange={(e) => setFirmName(e.target.value)}
            />
          </Field>
        </div>

        {kind === "payout" && (
          <div className="rounded-[12px] border border-profit/25 bg-profit/[0.06] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-muted">
            <p className="font-medium text-profit">{payoutDateHint(firmName || selectedChallenge?.firmName)}</p>
            <p className="mt-0.5">
              {selectedChallenge?.payoutsLowerDrawdownBalance === false
                ? "This account keeps payouts in the drawdown rule balance (gross-profit plan)."
                : "This payout lowers the account balance and drawdown cushion from this date onward."}
            </p>
          </div>
        )}

        <Field label="Notes" hint="optional" htmlFor="fee-note">
          <TextInput
            id="fee-note"
            placeholder="e.g. Reset after CPI day or Q4 payout #1"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>

        {error && (
          <p className="rounded-xl border border-loss/25 bg-loss/[0.06] px-3 py-2 text-[13px] text-loss">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="subtle" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="gold" loading={saving}>
            {editing ? "Save changes" : "Save entry"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
