"use client";

import { useMemo, type ReactNode } from "react";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import { challengeReminder } from "@/lib/challenges";
import { buildAccountEvaluation } from "@/lib/prop-rules";
import { firmMetaById } from "@/lib/prop-presets";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { CheckCircleIcon, PencilIcon, PlusIcon, StarIcon, TrashIcon } from "@/components/ui/icons";
import { FirmBadge } from "@/components/ui/firm-badge";
import { pnlClass } from "@/components/ui/misc";
import { CHALLENGE_STATUS, ddLabel, fmtDay, fmtPct0, signedPct, type ChallengeInfo } from "./lab-model";
import { Chip, KebabMenu, Progress, SectionLabel, Sheet, StatusPill, btn, btnText, plural, useRetained } from "./lab-ui";

export function ChallengeSheet({
  info,
  open,
  locked,
  onClose,
  onMakePrimary,
  onEdit,
  onDelete,
  onLogFee,
}: {
  info: ChallengeInfo | null;
  open: boolean;
  locked: boolean;
  onClose: () => void;
  onMakePrimary: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onLogFee?: (kind: "payout" | "eval_fee", challengeId: string) => void;
}) {
  const shown = useRetained(info);
  return (
    <Sheet
      open={open && !!info}
      onClose={onClose}
      locked={locked}
      label={shown ? `Account: ${shown.challenge.name}${shown.primary ? " (active)" : ""}` : "Account"}
      actions={
        shown && (
          <>
            {!shown.primary && (
              <button type="button" className={btnText} onClick={onMakePrimary}>
                <StarIcon className="h-3.5 w-3.5" />
                Set active
              </button>
            )}
            <button type="button" className={btnText} onClick={onEdit}>
              <PencilIcon className="h-3.5 w-3.5" />
              Edit
            </button>
            <KebabMenu
              label="More actions"
              items={[
                ...(onLogFee
                  ? [
                      {
                        label: "Log fee / reset",
                        icon: <PlusIcon />,
                        onClick: () => onLogFee("eval_fee", shown.challenge.id),
                      },
                    ]
                  : []),
                ...(shown.challenge.accountKind === "funded" && onLogFee
                  ? [
                      {
                        label: "Record payout",
                        icon: <CheckCircleIcon />,
                        onClick: () => onLogFee("payout", shown.challenge.id),
                      },
                    ]
                  : []),
                "divider" as const,
                { label: "Delete account", danger: true, icon: <TrashIcon />, onClick: onDelete },
              ]}
            />
          </>
        )
      }
    >
      {shown && <ChallengeBody info={shown} onLogFee={onLogFee} />}
    </Sheet>
  );
}

function ChallengeBody({
  info,
  onLogFee,
}: {
  info: ChallengeInfo;
  onLogFee?: (kind: "payout" | "eval_fee", challengeId: string) => void;
}) {
  const { challenge: c, progress: p, status, primary } = info;
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const hideBalances = useUi((s) => s.hideBalances);
  const evalData = useMemo(
    () => buildAccountEvaluation(c, entries, settings.feeLedger ?? []),
    [c, entries, settings.feeLedger],
  );

  const st = CHALLENGE_STATUS[status];
  const tradingDays = new Set(p.tradesList.map((t) => t.date)).size;
  const reminder = challengeReminder(p);
  const money = (n: number) => formatMoney(n, settings.currency, { masked: hideBalances });
  const signedMoney = (n: number) => formatSignedMoney(n, settings.currency, { masked: hideBalances });
  const ticks = p.milestones.filter((m) => m.fraction > 0 && m.fraction < 1).map((m) => m.fraction);
  const nextMilestone = p.reachedTarget ? null : p.milestones.find((m) => !m.passed && m.fraction > 0) ?? null;
  const barTone = status === "completed" ? "profit" : status === "breached" ? "loss" : undefined;

  const clockLabel =
    c.sessionClock === "futures"
      ? "Futures · 6:00 PM ET"
      : c.sessionClock === "cfd"
        ? "CFD & Forex · 5:00 PM ET"
        : "NY Calendar Day";

  const limits: [string, string][] = [["Session clock", clockLabel]];
  if (c.dailyProfitTarget) limits.push(["Daily profit target", money(c.dailyProfitTarget)]);
  if (evalData.dailyLoss.configured && evalData.dailyLoss.limit != null) {
    limits.push([
      `Daily loss (${evalData.dailyLoss.mode})`,
      `${money(evalData.dailyLoss.remaining ?? 0)} left of ${money(evalData.dailyLoss.limit)}`,
    ]);
  }
  if (evalData.consistency.configured) {
    limits.push([
      `Consistency (${evalData.consistency.limitPct}% max)`,
      evalData.consistency.ratioPct != null
        ? `${evalData.consistency.ratioPct.toFixed(1)}% · ${evalData.consistency.verdict}`
        : evalData.consistency.verdict,
    ]);
  }
  if (evalData.sessionDays.configured) {
    limits.push([
      evalData.accountKind === "funded" ? "Payout days" : "Minimum days",
      evalData.sessionDays.label,
    ]);
  }
  if (c.maxContracts) limits.push(["Max contracts", c.maxContracts]);
  if (c.tradeLimit) limits.push(["Trade limit per day", String(c.tradeLimit)]);
  if (c.presetVerifiedAt) limits.push(["Preset verified", c.presetVerifiedAt]);
  if (c.overriddenFields && c.overriddenFields.length > 0) {
    limits.push(["Manual overrides", c.overriddenFields.join(", ")]);
  }
  if (c.startDate || c.endDate) {
    limits.push(["Window", [c.startDate && fmtDay(c.startDate), c.endDate && fmtDay(c.endDate)].filter(Boolean).join(" → ")]);
  }

  return (
    <div className="space-y-7 px-5 pb-8 pt-2 sm:px-7">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={st.tone}>{st.label}</StatusPill>
          <StatusPill tone="neutral">
            {evalData.accountKind === "funded"
              ? "Funded"
              : evalData.accountKind === "personal"
                ? "Personal"
                : "Evaluation"}
          </StatusPill>
          {primary && (
            <StatusPill tone="gold">
              <StarIcon className="h-3 w-3" />
              Active
            </StatusPill>
          )}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <FirmBadge source={c} size="md" />
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-[26px] font-semibold leading-tight tracking-[-0.025em] text-ink">
              {c.name}
            </h2>
            <p className="mt-0.5 truncate text-[14px] text-muted">
              {c.firmName ? `${c.firmName}${c.planName ? ` · ${c.planName}` : ""} · ` : ""}
              {plural(tradingDays, "trading day")} · {plural(p.trades, "trade")}
            </p>
          </div>
        </div>
      </header>

      {/* Progress / Balance */}
      <section aria-label="Progress">
        <div className="flex items-end justify-between gap-3">
          <p className={cn("kpi text-[38px] tabular-nums", pnlClass(p.currentPnl))}>
            {signedMoney(p.currentPnl)}
          </p>
          {evalData.accountKind === "evaluation" && (
            <p className="pb-1.5 text-[14px] tabular-nums text-muted">{p.progressPct}% to target</p>
          )}
        </div>
        {evalData.accountKind === "evaluation" && p.targetBalance > p.startingBalance && (
          <>
            <div className="mt-3">
              <Progress value={p.progress} tone={barTone} ticks={ticks} size="lg" label={`${p.progressPct}% of target`} />
            </div>
            <div className="mt-2 flex justify-between text-[12.5px] tabular-nums text-faint">
              <span>{money(p.startingBalance)}</span>
              <span>{money(p.targetBalance)}</span>
            </div>
            {nextMilestone && (
              <p className="mt-4 text-[14px] text-muted">
                <span className="text-ink">Next milestone · {Math.round(nextMilestone.fraction * 100)}%</span>
                <span className="tabular-nums"> — {money(Math.max(0, nextMilestone.equity - p.currentEquity))} to go</span>
              </p>
            )}
          </>
        )}
        {reminder && <p className="mt-4 text-[14px] leading-relaxed text-muted">{reminder}</p>}
      </section>

      {onLogFee && (
        <div className="flex flex-wrap gap-2">
          {evalData.accountKind === "funded" && (
            <button
              type="button"
              onClick={() => onLogFee("payout", c.id)}
              className={cn(btn, "h-9 rounded-full px-3.5 text-[13px]")}
            >
              + Record payout
            </button>
          )}
          <button
            type="button"
            onClick={() => onLogFee("eval_fee", c.id)}
            className={cn(btn, "h-9 rounded-full px-3.5 text-[13px]")}
          >
            + Log fee / reset
          </button>
        </div>
      )}

      <Group title="Balance &amp; Prop Net">
        <Line label="Current balance" value={money(evalData.currentBalance)} />
        <Line label="Highest balance" value={money(p.highestBalance)} />
        {evalData.accountKind === "evaluation" && (
          <Line
            label="To target"
            value={p.reachedTarget ? "Reached" : money(p.distanceToTarget)}
            tone={p.reachedTarget ? "text-profit" : undefined}
          />
        )}
        <Line label="Fees spent" value={money(evalData.feesTotal)} tone={evalData.feesTotal > 0 ? "text-muted" : undefined} />
        <Line label="Payouts" value={money(evalData.payoutsTotal)} tone={evalData.payoutsTotal > 0 ? "text-profit" : undefined} />
        <Line
          label="Account net (payouts − fees)"
          value={signedMoney(evalData.accountNet)}
          tone={evalData.accountNet > 0 ? "text-profit" : evalData.accountNet < 0 ? "text-loss" : undefined}
        />
      </Group>

      <Group title={`Risk · ${ddLabel(p.drawdownMode, p.trailingBasis)}`}>
        <Line
          label="Drawdown"
          value={signedMoney(p.currentDrawdown)}
          tone={p.currentDrawdown > 0 ? "text-loss" : undefined}
        />
        <Line
          label={evalData.drawdown.isEstimate ? "Room to fail (est.)" : "Room to fail"}
          value={
            p.maxDrawdown > 0
              ? `${evalData.drawdown.isEstimate ? "≤ " : ""}${signedMoney(p.drawdownCushion)}`
              : "—"
          }
          tone={
            p.maxDrawdown > 0
              ? p.breached || p.remainingDrawdown <= p.maxDrawdown * 0.25
                ? "text-loss"
                : "text-profit"
              : undefined
          }
        />
        <Line
          label={evalData.drawdown.floorLocked ? "Drawdown floor (locked)" : "Drawdown floor"}
          value={p.maxDrawdown > 0 ? money(p.drawdownThreshold) : "—"}
        />
        {p.maxDrawdown > 0 && <Line label="Worst drawdown seen" value={money(p.maxObservedDrawdown)} />}
      </Group>

      <Group title="Performance">
        <Line label="Win rate" value={fmtPct0(p.winRate)} />
        <Line label="Average R" value={p.avgR != null ? `${signedPct(p.avgR)}R` : "—"} />
        <Line label="Rule adherence" value={fmtPct0(p.ruleAdherence)} />
      </Group>

      {(limits.length > 0 || !!c.instruments?.length) && (
        <Group title="Rules &amp; limits">
          {limits.map(([k, v]) => (
            <Line key={k} label={k} value={v} />
          ))}
          {!!c.instruments?.length && (
            <div>
              <dt>Instruments</dt>
              <dd>
                <span className="flex flex-wrap justify-end gap-1.5">
                  {c.instruments.map((x) => (
                    <Chip key={x}>{x}</Chip>
                  ))}
                </span>
              </dd>
            </div>
          )}
        </Group>
      )}

      {firmMetaById(c.firmId)?.sources?.[0] && (
        <section aria-label="Verification source" className="rounded-[14px] border border-line-soft bg-surface/65 p-3.5 text-[12.5px]">
          <p className="font-medium text-ink">Firm documentation</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {firmMetaById(c.firmId)!.sources.slice(0, 3).map((url, idx) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-md border border-line bg-raised px-2 py-0.5 text-[11.5px] font-medium text-gold hover:border-gold/50"
              >
                Source {idx + 1} ↗
              </a>
            ))}
          </div>
        </section>
      )}

      {c.notes && (
        <section aria-label="Description">
          <SectionLabel>Description</SectionLabel>
          <p className="mt-3 text-[15px] leading-relaxed text-muted">{c.notes}</p>
        </section>
      )}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <SectionLabel>{title}</SectionLabel>
      <dl className="lb-group lb-dl mt-3">{children}</dl>
    </section>
  );
}

function Line({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={tone}>{value}</dd>
    </div>
  );
}
