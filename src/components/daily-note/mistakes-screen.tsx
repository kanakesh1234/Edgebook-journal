"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  DEFAULT_MISSED_REASONS,
  type DailyNoteConfig,
  type DailyNoteMissedSetup,
  type DailyNoteMistakeItem,
  type DailyNoteRecord,
  type DayTradeSummary,
} from "@/lib/daily-note";
import { formatSignedMoney, nyHhmm } from "@/lib/format";
import { processImageFile, resolveImageUrl } from "@/lib/images";
import { dataStore } from "@/lib/services/storage";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import { cn, uid } from "@/lib/utils";
import {
  AlertTriangleIcon,
  BoltIcon,
  CameraIcon,
  FlameIcon,
  LinkIcon,
  LogOutIcon,
  PauseCircleIcon,
  PencilIcon,
  PlusIcon,
  RepeatIcon,
  SlidersIcon,
  SwitchIcon,
  XIcon,
} from "./daily-note-icons";

interface MistakesScreenProps {
  note: DailyNoteRecord;
  config: DailyNoteConfig;
  daySummary: DayTradeSummary;
  currency: CurrencyCode;
  hideBalances: boolean;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
  onUpdateConfig: (next: DailyNoteConfig) => void;
  onSaveChartImage: (imageId: string, blob: Blob) => Promise<void>;
}

const MISTAKE_ICONS: Record<string, typeof AlertTriangleIcon> = {
  FOMO: FlameIcon,
  Hesitated: PauseCircleIcon,
  "Changed plan": SwitchIcon,
  "Early exit": LogOutIcon,
  "Moved SL": SlidersIcon,
  Overtraded: RepeatIcon,
  Revenge: BoltIcon,
};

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
    return <div className="h-9 w-14 shrink-0 rounded-lg bg-well" />;
  }
  return (
    <img
      src={url}
      alt="Missed setup chart"
      className="h-9 w-14 shrink-0 rounded-lg object-cover"
    />
  );
}

function tradeShortLabel(
  t: JournalEntry,
  idx: number,
  currency: CurrencyCode,
  hideBalances: boolean,
): string {
  const inst = t.instrument?.trim() || `#${idx + 1}`;
  const time = t.entryTime?.trim() ? ` ${t.entryTime}` : "";
  const pnl = formatSignedMoney(t.pnl, currency, { masked: hideBalances });
  return `${inst}${time} · ${pnl}`;
}

export function MistakesScreen({
  note,
  config,
  daySummary,
  currency,
  hideBalances,
  onChange,
  onUpdateConfig,
  onSaveChartImage,
}: MistakesScreenProps) {
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.97 };

  const [editing, setEditing] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [popoverMistakeId, setPopoverMistakeId] = useState<string | null>(null);
  const [missedOpen, setMissedOpen] = useState(false);

  const [missedTime, setMissedTime] = useState(() => nyHhmm());
  const [missedReason, setMissedReason] = useState<string>(DEFAULT_MISSED_REASONS[0]);
  const [missedImageId, setMissedImageId] = useState<string | null>(null);
  const [uploadingChart, setUploadingChart] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mistakes = note.mistakes ?? [];
  const missedSetups = note.missedSetups ?? [];
  const tradeById = new Map(daySummary.trades.map((t) => [t.id, t]));

  const activePopoverMistake = popoverMistakeId
    ? mistakes.find((m) => m.id === popoverMistakeId) ?? null
    : null;

  const handleTileTap = (label: string) => {
    if (editing) return;
    const existing = mistakes.find((m) => m.label === label);
    if (existing) {
      if (daySummary.trades.length > 0) {
        setMissedOpen(false);
        setPopoverMistakeId((cur) => (cur === existing.id ? null : existing.id));
      } else {
        onChange({ mistakes: mistakes.filter((m) => m.id !== existing.id) });
      }
      return;
    }

    const autoTradeId = daySummary.trades.length === 1 ? daySummary.trades[0].id : null;
    const created: DailyNoteMistakeItem = {
      id: uid("dnm"),
      label,
      tradeId: autoTradeId,
    };
    onChange({ mistakes: [...mistakes, created] });
    if (daySummary.trades.length > 0) {
      setMissedOpen(false);
      setPopoverMistakeId(created.id);
    }
  };

  const linkTrade = (mistakeId: string, tradeId: string | null) => {
    onChange({
      mistakes: mistakes.map((m) => (m.id === mistakeId ? { ...m, tradeId } : m)),
    });
    setPopoverMistakeId(null);
  };

  const removeMistake = (mistakeId: string) => {
    onChange({ mistakes: mistakes.filter((m) => m.id !== mistakeId) });
    if (popoverMistakeId === mistakeId) setPopoverMistakeId(null);
  };

  const addPreset = () => {
    const label = newLabel.trim();
    if (!label || config.mistakeLabels.includes(label)) return;
    onUpdateConfig({
      ...config,
      mistakeLabels: [...config.mistakeLabels, label],
      updatedAt: Date.now(),
    });
    setNewLabel("");
  };

  const removePreset = (label: string) => {
    onUpdateConfig({
      ...config,
      mistakeLabels: config.mistakeLabels.filter((m) => m !== label),
      updatedAt: Date.now(),
    });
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
  };

  const removeMissedSetup = (id: string) => {
    onChange({ missedSetups: missedSetups.filter((m) => m.id !== id) });
  };

  return (
    <div
      className="relative mx-auto flex min-h-full w-full max-w-[700px] flex-col justify-center gap-5"
      style={{ "--screen-accent": "var(--dn-orange)" } as CSSProperties}
    >
      {/* Top right edit pencil */}
      <div className="flex items-center justify-end">
        <motion.button
          type="button"
          whileTap={tap}
          aria-pressed={editing}
          aria-label={editing ? "Done editing mistakes" : "Edit mistakes"}
          onClick={() => {
            setPopoverMistakeId(null);
            setMissedOpen(false);
            setEditing((v) => !v);
          }}
          style={
            editing
              ? {
                  backgroundColor: "color-mix(in srgb, var(--dn-orange) 16%, transparent)",
                  borderColor: "color-mix(in srgb, var(--dn-orange) 45%, transparent)",
                  color: "var(--dn-orange)",
                }
              : undefined
          }
          className={cn(
            "inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-[15px] font-medium transition-colors",
            editing
              ? ""
              : "border-line bg-raised/60 text-muted hover:border-line-strong hover:text-ink",
          )}
        >
          <PencilIcon className="h-4 w-4" />
          {editing && <span>Done</span>}
        </motion.button>
      </div>

      {/* Icon tiles in a 4-column grid + dashed Missed setup tile */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {config.mistakeLabels.map((label) => {
          const matched = mistakes.find((m) => m.label === label);
          const linkedTrade = matched?.tradeId ? tradeById.get(matched.tradeId) : undefined;
          const Icon = MISTAKE_ICONS[label] ?? AlertTriangleIcon;

          return (
            <div key={label} className="relative">
              <motion.button
                type="button"
                aria-pressed={Boolean(matched)}
                whileTap={editing ? undefined : tap}
                onClick={() => handleTileTap(label)}
                className={cn(
                  "flex min-h-[104px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 py-3 text-center transition-colors",
                  matched
                    ? "border-loss/45 bg-loss/14 text-loss"
                    : "border-line bg-raised/50 text-muted hover:border-line-strong hover:text-ink",
                )}
              >
                <Icon className="h-6 w-6 shrink-0" />
                <span className="text-[16px] font-medium leading-tight">{label}</span>
                {matched && (
                  <span className="tabular text-[15px] font-semibold leading-tight">
                    {linkedTrade
                      ? formatSignedMoney(linkedTrade.pnl, currency, { masked: hideBalances })
                      : daySummary.trades.length > 0
                        ? "Link trade"
                        : "Logged"}
                  </span>
                )}
              </motion.button>

              {editing && (
                <button
                  type="button"
                  aria-label={`Remove ${label}`}
                  onClick={() => removePreset(label)}
                  className="absolute -right-1.5 -top-1.5 grid h-7 w-7 place-items-center rounded-full border border-line-strong bg-surface text-muted shadow-sm hover:border-loss/50 hover:text-loss"
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {/* Extra dashed tile: Missed setup */}
        <motion.button
          type="button"
          whileTap={tap}
          aria-expanded={missedOpen}
          onClick={() => {
            setPopoverMistakeId(null);
            setMissedOpen((v) => !v);
          }}
          style={
            missedSetups.length > 0
              ? {
                  backgroundColor: "color-mix(in srgb, var(--dn-orange) 12%, transparent)",
                  borderColor: "color-mix(in srgb, var(--dn-orange) 48%, transparent)",
                }
              : undefined
          }
          className={cn(
            "flex min-h-[104px] w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed px-3 py-3 text-center transition-colors",
            missedSetups.length > 0
              ? "text-ink"
              : "border-line-strong bg-transparent text-muted hover:border-ink/40 hover:text-ink",
          )}
        >
          <PlusIcon
            className="h-6 w-6 shrink-0"
            style={missedSetups.length > 0 ? { color: "var(--dn-orange)" } : undefined}
          />
          <span className="text-[16px] font-medium leading-tight">Missed setup</span>
          {missedSetups.length > 0 && (
            <span
              className="tabular max-w-full truncate text-[15px] font-medium leading-tight"
              style={{ color: "var(--dn-orange)" }}
            >
              {missedSetups.length === 1
                ? `${missedSetups[0].time} · ${missedSetups[0].reason}`
                : `${missedSetups.length} logged`}
            </span>
          )}
        </motion.button>
      </div>

      {/* Edit mode: add custom mistake */}
      {editing && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-line bg-raised/50 px-4 py-2.5">
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") addPreset();
            }}
            placeholder="New mistake label..."
            className="h-10 flex-1 bg-transparent text-[17px] text-ink placeholder:text-muted/70 focus:outline-none"
          />
          <motion.button
            type="button"
            whileTap={tap}
            onClick={addPreset}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-raised px-4 text-[15px] font-medium text-ink transition-colors hover:bg-well-hover"
          >
            <PlusIcon className="h-4 w-4" />
            <span>Add</span>
          </motion.button>
        </div>
      )}

      {/* Popover: Link trade to selected mistake */}
      <AnimatePresence>
        {activePopoverMistake && (
          <motion.div
            key={`mistake-pop-${activePopoverMistake.id}`}
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 4 }}
            transition={{ duration: reduced ? 0.01 : 0.16, ease: [0.32, 0.72, 0, 1] }}
            className="rounded-2xl border border-line-strong bg-overlay p-4 shadow-overlay"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-[17px] font-semibold text-ink">
                <LinkIcon className="h-4 w-4 text-muted" />
                <span>{activePopoverMistake.label}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => removeMistake(activePopoverMistake.id)}
                  className="h-9 rounded-full border border-loss/35 bg-loss/10 px-3.5 text-[15px] font-medium text-loss transition-colors hover:bg-loss/18"
                >
                  Remove
                </button>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setPopoverMistakeId(null)}
                  className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-well-hover hover:text-ink"
                >
                  <XIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            {daySummary.trades.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {daySummary.trades.map((t, i) => {
                  const isLinked = activePopoverMistake.tradeId === t.id;
                  return (
                    <motion.button
                      key={t.id}
                      type="button"
                      whileTap={tap}
                      onClick={() =>
                        linkTrade(activePopoverMistake.id, isLinked ? null : t.id)
                      }
                      className={cn(
                        "tabular h-10 rounded-xl border px-3.5 text-[15px] font-medium transition-colors",
                        isLinked
                          ? "border-loss/45 bg-loss/14 text-loss"
                          : "border-line bg-raised/60 text-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {tradeShortLabel(t, i, currency, hideBalances)}
                    </motion.button>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Popover: Missed setup */}
      <AnimatePresence>
        {missedOpen && (
          <motion.div
            key="missed-setup-popover"
            initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 6 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 4 }}
            transition={{ duration: reduced ? 0.01 : 0.16, ease: [0.32, 0.72, 0, 1] }}
            className="space-y-4 rounded-2xl border border-line-strong bg-overlay p-4 shadow-overlay"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="text-[17px] font-semibold text-ink">Missed setups</span>
              <button
                type="button"
                aria-label="Close missed setup panel"
                onClick={() => setMissedOpen(false)}
                className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-well-hover hover:text-ink"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>

            {missedSetups.length > 0 && (
              <div className="divide-y divide-line-soft rounded-xl border border-line bg-raised/40">
                {missedSetups.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      {item.imageId && <MissedChartThumb imageId={item.imageId} />}
                      <span className="tabular text-[15px] font-semibold text-ink">
                        {item.time}
                      </span>
                      <span className="truncate text-[15px] text-muted">{item.reason}</span>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove missed setup"
                      onClick={() => removeMissedSetup(item.id)}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted hover:bg-well-hover hover:text-ink"
                    >
                      <XIcon className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="time"
                  value={missedTime}
                  onChange={(e) => setMissedTime(e.target.value)}
                  aria-label="Missed setup time"
                  className="tabular h-10 rounded-xl border border-line bg-surface px-3 text-[15px] text-ink focus:border-line-strong focus:outline-none"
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
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-raised/60 px-3.5 text-[15px] font-medium text-muted hover:border-line-strong hover:text-ink"
                >
                  <CameraIcon className="h-4 w-4" />
                  <span>{uploadingChart ? "Saving…" : missedImageId ? "Chart added" : "Chart"}</span>
                </button>
                <motion.button
                  type="button"
                  whileTap={tap}
                  onClick={commitMissedSetup}
                  className="ml-auto h-10 rounded-xl border border-line-strong bg-raised px-4 text-[15px] font-medium text-ink hover:bg-well-hover"
                >
                  Add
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
                      style={
                        active
                          ? {
                              backgroundColor: "color-mix(in srgb, var(--dn-orange) 15%, transparent)",
                              borderColor: "color-mix(in srgb, var(--dn-orange) 45%, transparent)",
                            }
                          : undefined
                      }
                      className={cn(
                        "h-9 rounded-full border px-3.5 text-[15px] font-medium transition-colors",
                        active
                          ? "text-ink"
                          : "border-line bg-transparent text-muted hover:text-ink",
                      )}
                    >
                      {r}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
