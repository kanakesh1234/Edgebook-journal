"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  DEFAULT_EMOTION_LABELS,
  DEFAULT_MISSED_REASONS,
  type DailyNoteConfig,
  type DailyNoteEmotionEntry,
  type DailyNoteMissedSetup,
  type DailyNoteMistakeItem,
  type DailyNoteRecord,
  type DailyNoteVerdict,
  type DayTradeSummary,
  type ResolvedDayPlan,
} from "@/lib/daily-note";
import { formatPct, formatSignedMoney, nyHhmm } from "@/lib/format";
import { processImageFile, resolveImageUrl } from "@/lib/images";
import { dataStore } from "@/lib/services/storage";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import { IntradayCurve } from "./intraday-curve";

interface ReviewStageProps {
  note: DailyNoteRecord;
  config: DailyNoteConfig;
  resolvedPlan: ResolvedDayPlan;
  daySummary: DayTradeSummary;
  currency: CurrencyCode;
  hideBalances: boolean;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
  onUpdateConfig: (next: DailyNoteConfig) => void;
  onSaveChartImage: (imageId: string, blob: Blob) => Promise<void>;
}

const VERDICTS: { value: DailyNoteVerdict; label: string }[] = [
  { value: "right", label: "Right" },
  { value: "partly", label: "Partly" },
  { value: "wrong", label: "Wrong" },
];

const LEVELS: Array<1 | 2 | 3 | 4 | 5> = [1, 2, 3, 4, 5];

function MissedChartThumb({ imageId }: { imageId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void resolveImageUrl(imageId, (id) => dataStore.getImage(id)).then((u) => {
      if (alive && u) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [imageId]);

  if (!url) {
    return <div className="h-8 w-12 shrink-0 rounded bg-well" />;
  }
  return (
    <img
      src={url}
      alt="Missed setup chart"
      className="h-8 w-12 shrink-0 rounded object-cover"
    />
  );
}

function tradeShortLabel(t: JournalEntry, idx: number, currency: CurrencyCode, hideBalances: boolean): string {
  const inst = t.instrument?.trim() || `#${idx + 1}`;
  const time = t.entryTime?.trim() ? ` ${t.entryTime} NY` : "";
  const pnl = formatSignedMoney(t.pnl, currency, { masked: hideBalances });
  return `${inst}${time} · ${pnl}`;
}

export function ReviewStage({
  note,
  config,
  resolvedPlan,
  daySummary,
  currency,
  hideBalances,
  onChange,
  onUpdateConfig,
  onSaveChartImage,
}: ReviewStageProps) {
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.97 };

  const [editingRules, setEditingRules] = useState(false);
  const [newRuleLabel, setNewRuleLabel] = useState("");

  const [editingMistakes, setEditingMistakes] = useState(false);
  const [newMistakeLabel, setNewMistakeLabel] = useState("");
  const [linkingMistakeId, setLinkingMistakeId] = useState<string | null>(null);

  const [addingChange, setAddingChange] = useState(false);
  const [changeText, setChangeText] = useState("");

  const [addingMissed, setAddingMissed] = useState(false);
  const [missedTime, setMissedTime] = useState(() => nyHhmm());
  const [missedReason, setMissedReason] = useState<string>(DEFAULT_MISSED_REASONS[0]);
  const [missedImageId, setMissedImageId] = useState<string | null>(null);
  const [uploadingChart, setUploadingChart] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [mindTab, setMindTab] = useState<"after" | "before">("after");

  const locked = resolvedPlan.locked;
  const ruleChecks = note.ruleChecks ?? {};
  const mistakes = note.mistakes ?? [];
  const missedSetups = note.missedSetups ?? [];
  const planChanges = note.planChanges ?? [];

  const tradeById = new Map(daySummary.trades.map((t) => [t.id, t]));

  const netPnlText =
    daySummary.tradeCount > 0
      ? formatSignedMoney(daySummary.netPnl, currency, { masked: hideBalances })
      : "–";
  const netPnlTone =
    daySummary.tradeCount === 0 || hideBalances
      ? "text-ink"
      : daySummary.netPnl > 0
        ? "text-profit"
        : daySummary.netPnl < 0
          ? "text-loss"
          : "text-ink";

  const cycleRule = (ruleId: string) => {
    const cur = ruleChecks[ruleId];
    const nextChecks = { ...ruleChecks };
    if (cur === undefined) nextChecks[ruleId] = true;
    else if (cur === true) nextChecks[ruleId] = false;
    else delete nextChecks[ruleId];
    onChange({ ruleChecks: nextChecks });
  };

  const addRule = () => {
    const label = newRuleLabel.trim();
    if (!label) return;
    onUpdateConfig({
      ...config,
      rules: [...config.rules, { id: uid("dnr"), label }],
      updatedAt: Date.now(),
    });
    setNewRuleLabel("");
  };

  const removeRule = (id: string) => {
    onUpdateConfig({
      ...config,
      rules: config.rules.filter((r) => r.id !== id),
      updatedAt: Date.now(),
    });
  };

  const toggleMistake = (label: string) => {
    const existing = mistakes.find((m) => m.label === label);
    if (existing) {
      onChange({ mistakes: mistakes.filter((m) => m.id !== existing.id) });
      if (linkingMistakeId === existing.id) setLinkingMistakeId(null);
      return;
    }
    const autoTradeId = daySummary.trades.length === 1 ? daySummary.trades[0].id : null;
    const created: DailyNoteMistakeItem = {
      id: uid("dnm"),
      label,
      tradeId: autoTradeId,
    };
    onChange({ mistakes: [...mistakes, created] });
    if (daySummary.trades.length > 1) {
      setLinkingMistakeId(created.id);
    }
  };

  const linkMistakeTrade = (mistakeId: string, tradeId: string | null) => {
    onChange({
      mistakes: mistakes.map((m) => (m.id === mistakeId ? { ...m, tradeId } : m)),
    });
    setLinkingMistakeId(null);
  };

  const addMistakePreset = () => {
    const label = newMistakeLabel.trim();
    if (!label || config.mistakeLabels.includes(label)) return;
    onUpdateConfig({
      ...config,
      mistakeLabels: [...config.mistakeLabels, label],
      updatedAt: Date.now(),
    });
    setNewMistakeLabel("");
  };

  const removeMistakePreset = (label: string) => {
    onUpdateConfig({
      ...config,
      mistakeLabels: config.mistakeLabels.filter((m) => m !== label),
      updatedAt: Date.now(),
    });
  };

  const commitPlanChange = () => {
    const text = changeText.trim();
    if (!text) return;
    onChange({
      planChanges: [...planChanges, { id: uid("dnc"), note: text, at: Date.now() }],
    });
    setChangeText("");
    setAddingChange(false);
  };

  const handleChartUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingChart(true);
    try {
      const processed = await processImageFile(file);
      await onSaveChartImage(processed.meta.id, processed.blob);
      setMissedImageId(processed.meta.id);
    } finally {
      setUploadingChart(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const commitMissedSetup = () => {
    const item: DailyNoteMissedSetup = {
      id: uid("dnms"),
      time: missedTime.trim() || nyHhmm(),
      reason: missedReason,
      imageId: missedImageId,
    };
    onChange({ missedSetups: [...missedSetups, item] });
    setMissedImageId(null);
    setAddingMissed(false);
  };

  const removeMissedSetup = (id: string) => {
    onChange({ missedSetups: missedSetups.filter((m) => m.id !== id) });
  };

  const activeMind: DailyNoteEmotionEntry | null =
    mindTab === "after" ? note.mindAfter ?? null : note.mindBefore ?? null;

  const setActiveMind = (next: DailyNoteEmotionEntry | null) => {
    if (mindTab === "after") onChange({ mindAfter: next });
    else onChange({ mindBefore: next });
  };

  const keptCount = config.rules.filter((r) => ruleChecks[r.id] === true).length;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] md:gap-8">
      {/* LEFT COLUMN: Hero P&L + quiet stats + curve + Plan vs actual */}
      <div className="space-y-6">
        {/* Hero Net P&L + one quiet line under it */}
        <section className="space-y-2">
          <div className="text-[11px] font-medium text-muted">Net P&amp;L</div>
          <div className={cn("num text-[32px] font-semibold leading-none tracking-[-0.02em]", netPnlTone)}>
            {netPnlText}
          </div>
          <div className="num flex flex-wrap items-center gap-2 pt-1 text-[13px] text-muted">
            <span>
              {daySummary.tradeCount > 0
                ? `${daySummary.tradeCount} ${daySummary.tradeCount === 1 ? "trade" : "trades"}`
                : "No trades"}
            </span>
            <span aria-hidden="true">·</span>
            <span>{daySummary.winRate !== null ? `${formatPct(daySummary.winRate, 0)} win` : "– win"}</span>
            <span aria-hidden="true">·</span>
            <span
              className={cn(
                daySummary.totalR === null
                  ? "text-muted"
                  : daySummary.totalR > 0
                    ? "text-profit"
                    : daySummary.totalR < 0
                      ? "text-loss"
                      : "text-muted",
              )}
            >
              {daySummary.totalR !== null
                ? `${daySummary.totalR > 0 ? "+" : ""}${daySummary.totalR}R`
                : "– R"}
            </span>
          </div>
        </section>

        {/* Intraday curve (shorter, zero line, NY trade times, hover popover) */}
        <section className="border-t border-line-soft pt-4">
          <IntradayCurve
            date={note.date}
            points={daySummary.curve}
            dayNetPnl={daySummary.netPnl}
            currency={currency}
            hideBalances={hideBalances}
          />
        </section>

        {/* Plan vs actual — simple label-value rows separated by hairlines */}
        <section className="space-y-2 border-t border-line-soft pt-4">
          <div className="flex items-center justify-between gap-2 pb-1">
            <h3 className="text-[15px] font-semibold text-ink">Plan vs actual</h3>
            {locked && (
              <span className="num inline-flex items-center gap-1 text-[11px] text-muted">
                <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                {nyHhmm(locked.lockedAt)} NY
              </span>
            )}
          </div>

          <div className="divide-y divide-line-soft border-y border-line-soft">
            {[
              { label: "Plan bias", value: locked?.bias },
              { label: "SMT", value: locked?.smt },
              { label: "Liquidity", value: locked?.liquidity },
              { label: "PD array", value: locked?.pdArray },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-4 py-2 text-[13px]">
                <span className="shrink-0 text-muted">{row.label}</span>
                <span className="truncate text-right font-medium text-ink">{row.value || "–"}</span>
              </div>
            ))}

            {/* Verdict row labelled "Bias" */}
            <div className="flex items-center justify-between gap-4 py-2 text-[13px]">
              <span className="shrink-0 text-muted">Bias</span>
              <div className="inline-flex items-center gap-1" role="radiogroup" aria-label="Bias verdict">
                {VERDICTS.map((v) => {
                  const active = note.planVerdict === v.value;
                  return (
                    <motion.button
                      key={v.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      whileTap={tap}
                      onClick={() => onChange({ planVerdict: active ? null : v.value })}
                      className={cn(
                        "h-7 rounded-md px-2.5 text-[11px] font-medium transition-colors",
                        active
                          ? v.value === "right"
                            ? "bg-profit/16 text-profit ring-1 ring-profit/35"
                            : v.value === "wrong"
                              ? "bg-loss/16 text-loss ring-1 ring-loss/35"
                              : "bg-gold/[0.16] text-gold ring-1 ring-gold/40"
                          : "text-muted hover:bg-well-hover hover:text-ink",
                      )}
                    >
                      {v.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Timestamped plan changes */}
          {(resolvedPlan.liveDiff || planChanges.length > 0) && (
            <div className="space-y-1 pt-2">
              {resolvedPlan.liveDiff && (
                <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                  <span className="truncate">
                    Updated: {resolvedPlan.liveDiff.bias || "–"}
                    {resolvedPlan.liveDiff.liquidity ? ` · ${resolvedPlan.liveDiff.liquidity}` : ""}
                  </span>
                  <span className="num shrink-0">{nyHhmm(resolvedPlan.liveDiff.updatedAt)} NY</span>
                </div>
              )}
              {planChanges.map((ch) => (
                <div key={ch.id} className="flex items-center justify-between gap-2 text-[13px] text-ink">
                  <span className="truncate">{ch.note}</span>
                  <span className="num shrink-0 text-[11px] text-muted">{nyHhmm(ch.at)} NY</span>
                </div>
              ))}
            </div>
          )}

          {addingChange ? (
            <div className="flex items-center gap-2 pt-2">
              <input
                type="text"
                value={changeText}
                onChange={(e) => setChangeText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitPlanChange();
                  if (e.key === "Escape") setAddingChange(false);
                }}
                placeholder="What changed?"
                autoFocus
                className="h-8 flex-1 border-b border-line bg-transparent px-1 text-[13px] text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
              />
              <motion.button
                type="button"
                whileTap={tap}
                onClick={commitPlanChange}
                className="h-7 rounded-md bg-gold-strong px-3 text-[11px] font-semibold text-on-gold"
              >
                Add
              </motion.button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setAddingChange(true)}
              className="pt-1 text-[11px] font-medium text-muted transition-colors hover:text-ink"
            >
              + Log change
            </button>
          )}
        </section>
      </div>

      {/* RIGHT COLUMN: Rules, Mind, Mistakes, Missed setup, Tomorrow */}
      <div className="space-y-4 md:border-l md:border-line-soft md:pl-8">
        {/* 1. Rules — smaller chips, neutral until tapped */}
        <section className="space-y-2 pb-4 border-b border-line-soft">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold text-ink">Rules</h3>
              <span className="num text-[11px] text-muted">
                {keptCount}/{config.rules.length}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setEditingRules((v) => !v)}
              className="text-[11px] font-medium text-muted transition-colors hover:text-ink"
            >
              {editingRules ? "Done" : "Edit"}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {config.rules.map((rule) => {
              const state = ruleChecks[rule.id];
              return (
                <div key={rule.id} className="inline-flex items-center gap-1">
                  <motion.button
                    type="button"
                    whileTap={tap}
                    aria-pressed={state === true}
                    onClick={() => cycleRule(rule.id)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                      state === true
                        ? "border-profit/40 bg-profit/14 text-profit"
                        : state === false
                          ? "border-loss/40 bg-loss/14 text-loss"
                          : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                    )}
                  >
                    <span>{rule.label}</span>
                  </motion.button>
                  {editingRules && (
                    <button
                      type="button"
                      aria-label={`Remove ${rule.label}`}
                      onClick={() => removeRule(rule.id)}
                      className="grid h-5 w-5 place-items-center rounded-full text-[13px] text-muted hover:bg-well-hover hover:text-ink"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {editingRules && (
            <div className="flex items-center gap-2 pt-2">
              <input
                type="text"
                value={newRuleLabel}
                onChange={(e) => setNewRuleLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addRule();
                }}
                placeholder="New rule"
                className="h-8 flex-1 border-b border-line bg-transparent px-1 text-[13px] text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
              />
              <motion.button
                type="button"
                whileTap={tap}
                onClick={addRule}
                className="h-7 rounded-md bg-gold-strong px-3 text-[11px] font-semibold text-on-gold"
              >
                Add
              </motion.button>
            </div>
          )}
        </section>

        {/* 2. Mind (Before / After) */}
        <section className="space-y-2 pb-4 border-b border-line-soft">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold text-ink">Mind</h3>
            <div className="inline-flex items-center gap-1 rounded-md bg-well p-0.5">
              {(["before", "after"] as const).map((tab) => {
                const active = mindTab === tab;
                const entry = tab === "before" ? note.mindBefore : note.mindAfter;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setMindTab(tab)}
                    className={cn(
                      "h-6 rounded px-2 text-[11px] font-medium capitalize transition-colors",
                      active ? "bg-gold/[0.16] text-ink ring-1 ring-gold/40" : "text-muted hover:text-ink",
                    )}
                  >
                    {tab}
                    {entry ? ` · ${entry.intensity}` : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {DEFAULT_EMOTION_LABELS.map((emotion) => {
              const active = activeMind?.emotion === emotion;
              return (
                <motion.button
                  key={emotion}
                  type="button"
                  aria-pressed={active}
                  whileTap={tap}
                  onClick={() =>
                    setActiveMind(
                      active ? null : { emotion, intensity: activeMind?.intensity ?? 3 },
                    )
                  }
                  className={cn(
                    "h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                    active
                      ? "border-gold/45 bg-gold/[0.14] text-ink"
                      : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {emotion}
                </motion.button>
              );
            })}
          </div>

          {activeMind && (
            <div className="flex items-center justify-between gap-4 pt-2">
              <span className="text-[11px] font-medium text-muted">Intensity</span>
              <div className="flex items-center gap-1" role="radiogroup" aria-label={`${mindTab} emotion intensity`}>
                {LEVELS.map((lvl) => {
                  const active = activeMind.intensity === lvl;
                  return (
                    <motion.button
                      key={lvl}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      whileTap={tap}
                      onClick={() => setActiveMind({ ...activeMind, intensity: lvl })}
                      className={cn(
                        "num grid h-7 w-7 place-items-center rounded-md border text-[11px] font-medium transition-colors",
                        active
                          ? "border-gold/50 bg-gold-strong text-on-gold"
                          : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {lvl}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* 3. Mistakes (editable, linked to trade for cost) */}
        <section className="space-y-2 pb-4 border-b border-line-soft">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold text-ink">Mistakes</h3>
              <span className="num text-[11px] text-muted">{mistakes.length || "–"}</span>
            </div>
            <button
              type="button"
              onClick={() => setEditingMistakes((v) => !v)}
              className="text-[11px] font-medium text-muted transition-colors hover:text-ink"
            >
              {editingMistakes ? "Done" : "Edit"}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {config.mistakeLabels.map((label) => {
              const matched = mistakes.find((m) => m.label === label);
              const linkedTrade = matched?.tradeId ? tradeById.get(matched.tradeId) : undefined;
              return (
                <div key={label} className="inline-flex items-center gap-1">
                  <motion.button
                    type="button"
                    whileTap={tap}
                    aria-pressed={Boolean(matched)}
                    onClick={() => toggleMistake(label)}
                    className={cn(
                      "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                      matched
                        ? "border-loss/40 bg-loss/14 text-loss"
                        : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                    )}
                  >
                    <span>{label}</span>
                    {linkedTrade && (
                      <span className="num">
                        {formatSignedMoney(linkedTrade.pnl, currency, { masked: hideBalances })}
                      </span>
                    )}
                  </motion.button>
                  {matched && daySummary.trades.length > 0 && !editingMistakes && (
                    <button
                      type="button"
                      onClick={() =>
                        setLinkingMistakeId((cur) => (cur === matched.id ? null : matched.id))
                      }
                      className="text-[11px] font-medium text-muted underline-offset-2 hover:text-ink hover:underline"
                    >
                      {linkedTrade ? "Change" : "Link"}
                    </button>
                  )}
                  {editingMistakes && (
                    <button
                      type="button"
                      aria-label={`Remove ${label}`}
                      onClick={() => removeMistakePreset(label)}
                      className="grid h-5 w-5 place-items-center rounded-full text-[13px] text-muted hover:bg-well-hover hover:text-ink"
                    >
                      ×
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {linkingMistakeId && daySummary.trades.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <span className="text-[11px] text-muted">Trade:</span>
              {daySummary.trades.map((t, i) => {
                const curMistake = mistakes.find((m) => m.id === linkingMistakeId);
                const isLinked = curMistake?.tradeId === t.id;
                return (
                  <motion.button
                    key={t.id}
                    type="button"
                    whileTap={tap}
                    onClick={() => linkMistakeTrade(linkingMistakeId, isLinked ? null : t.id)}
                    className={cn(
                      "num h-7 rounded-md border px-2 text-[11px] font-medium transition-colors",
                      isLinked
                        ? "border-gold/50 bg-gold/[0.14] text-ink"
                        : "border-line bg-transparent text-muted hover:text-ink",
                    )}
                  >
                    {tradeShortLabel(t, i, currency, hideBalances)}
                  </motion.button>
                );
              })}
            </div>
          )}

          {editingMistakes && (
            <div className="flex items-center gap-2 pt-2">
              <input
                type="text"
                value={newMistakeLabel}
                onChange={(e) => setNewMistakeLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addMistakePreset();
                }}
                placeholder="New mistake"
                className="h-8 flex-1 border-b border-line bg-transparent px-1 text-[13px] text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
              />
              <motion.button
                type="button"
                whileTap={tap}
                onClick={addMistakePreset}
                className="h-7 rounded-md bg-gold-strong px-3 text-[11px] font-semibold text-on-gold"
              >
                Add
              </motion.button>
            </div>
          )}
        </section>

        {/* 4. Missed setup */}
        <section className="space-y-2 pb-4 border-b border-line-soft">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold text-ink">Missed setup</h3>
              <span className="num text-[11px] text-muted">{missedSetups.length || "–"}</span>
            </div>
            <button
              type="button"
              onClick={() => setAddingMissed((v) => !v)}
              className="text-[11px] font-medium text-muted transition-colors hover:text-ink"
            >
              {addingMissed ? "Cancel" : "+ Add"}
            </button>
          </div>

          {missedSetups.length > 0 && (
            <div className="divide-y divide-line-soft">
              {missedSetups.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {item.imageId && <MissedChartThumb imageId={item.imageId} />}
                    <span className="num text-[13px] font-medium text-ink">{item.time} NY</span>
                    <span className="truncate text-[13px] text-muted">{item.reason}</span>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove missed setup"
                    onClick={() => removeMissedSetup(item.id)}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded text-[13px] text-muted hover:bg-well-hover hover:text-ink"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          {addingMissed && (
            <div className="space-y-2 pt-2">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={missedTime}
                  onChange={(e) => setMissedTime(e.target.value)}
                  aria-label="Missed setup time (NY)"
                  className="num h-8 border-b border-line bg-transparent px-1 text-[13px] text-ink focus:border-gold focus:outline-none"
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleChartUpload(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  disabled={uploadingChart}
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 rounded-md border border-line px-2.5 text-[11px] font-medium text-muted hover:border-line-strong hover:text-ink"
                >
                  {uploadingChart ? "Saving…" : missedImageId ? "Chart ✓" : "+ Chart"}
                </button>
                <motion.button
                  type="button"
                  whileTap={tap}
                  onClick={commitMissedSetup}
                  className="ml-auto h-7 rounded-md bg-gold-strong px-3 text-[11px] font-semibold text-on-gold"
                >
                  Save
                </motion.button>
              </div>
              <div className="flex flex-wrap gap-2">
                {DEFAULT_MISSED_REASONS.map((r) => {
                  const active = missedReason === r;
                  return (
                    <motion.button
                      key={r}
                      type="button"
                      whileTap={tap}
                      onClick={() => setMissedReason(r)}
                      className={cn(
                        "h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                        active
                          ? "border-gold/45 bg-gold/[0.14] text-ink"
                          : "border-line bg-transparent text-muted hover:text-ink",
                      )}
                    >
                      {r}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* 5. Tomorrow: one clean "If ___, then ___" rule */}
        <section className="space-y-2">
          <h3 className="text-[15px] font-semibold text-ink">Tomorrow</h3>
          <div className="grid grid-cols-1 gap-2">
            <label className="flex items-center gap-2 border-b border-line py-1 focus-within:border-gold">
              <span className="w-8 shrink-0 text-[13px] font-medium text-muted">If</span>
              <input
                type="text"
                value={note.tomorrowIf ?? ""}
                onChange={(e) => onChange({ tomorrowIf: e.target.value })}
                placeholder="first trade stops out"
                aria-label="Tomorrow if trigger"
                className="h-7 w-full bg-transparent text-[13px] text-ink placeholder:text-muted/60 focus:outline-none"
              />
            </label>
            <label className="flex items-center gap-2 border-b border-line py-1 focus-within:border-gold">
              <span className="w-8 shrink-0 text-[13px] font-medium text-muted">then</span>
              <input
                type="text"
                value={note.tomorrowThen ?? ""}
                onChange={(e) => onChange({ tomorrowThen: e.target.value })}
                placeholder="step away 15m"
                aria-label="Tomorrow then action"
                className="h-7 w-full bg-transparent text-[13px] text-ink placeholder:text-muted/60 focus:outline-none"
              />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
