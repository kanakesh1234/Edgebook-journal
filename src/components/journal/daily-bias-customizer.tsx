"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, Reorder, useReducedMotion } from "motion/react";
import { Modal } from "@/components/ui/modal";
import { haptic } from "@/lib/haptics";
import { cn, uid } from "@/lib/utils";
import {
  countCategoryHistoryUsage,
  countOptionHistoryUsage,
  defaultDailyBiasConfig,
  defaultSummaryFields,
  resolveDailyBiasConfig,
  type DailyBiasAccentId,
  type DailyBiasCategoryConfig,
  type DailyBiasConfig,
  type DailyBiasIconId,
  type DailyBiasOption,
  type DailyBiasOptionGroup,
  type DailyBiasRead,
  type DailyBiasSummaryFieldConfig,
  type DailyBiasTier,
} from "@/lib/daily-bias";
import { IconClose } from "./flow-ui";
import {
  DAILY_BIAS_ACCENT_LIST,
  DAILY_BIAS_ACCENTS,
  DAILY_BIAS_FONT_STYLE,
  DAILY_BIAS_ICON_LIST,
  DailyBiasIcon,
  SPRING_PANEL,
  SPRING_PRESS,
  SPRING_SEGMENT,
  WEBKIT_BLUR_XL,
} from "./daily-bias-visuals";

const TIERS: { id: DailyBiasTier; label: string }[] = [
  { id: "quick", label: "Quick" },
  { id: "more", label: "More" },
  { id: "hidden", label: "Hidden" },
];

type CustomizerTab = "categories" | "smt" | "anchors" | "summary";

function ActionIconButton({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        haptic.selection();
        onClick();
      }}
      className={cn(
        "grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted outline-none transition-colors active:scale-95 disabled:pointer-events-none disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-gold/60",
        danger ? "hover:bg-loss/12 hover:text-loss" : "hover:bg-ink/[0.06] hover:text-ink dark:hover:bg-white/[0.08]",
      )}
    >
      {children}
    </button>
  );
}

function ColorPickerRow({
  value,
  onChange,
  allowNone = false,
}: {
  value?: DailyBiasAccentId;
  onChange: (next?: DailyBiasAccentId) => void;
  allowNone?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Accent color">
      {allowNone && (
        <button
          type="button"
          role="radio"
          aria-checked={!value}
          aria-label="Default color"
          onClick={() => {
            haptic.selection();
            onChange(undefined);
          }}
          className={cn(
            "grid h-8 w-8 place-items-center rounded-full border text-[13px] font-medium outline-none transition-transform active:scale-90 focus-visible:ring-2 focus-visible:ring-gold/60",
            !value
              ? "border-gold bg-gold/[0.15] text-gold-deep dark:text-gold"
              : "border-line bg-surface text-muted hover:border-line-strong",
          )}
        >
          —
        </button>
      )}
      {DAILY_BIAS_ACCENT_LIST.map((acc) => {
        const selected = value === acc.id;
        return (
          <button
            key={acc.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={acc.label}
            title={acc.label}
            onClick={() => {
              haptic.selection();
              onChange(acc.id);
            }}
            className={cn(
              "grid h-8 w-8 place-items-center rounded-full outline-none transition-transform active:scale-90 focus-visible:ring-2 focus-visible:ring-gold/60",
              selected
                ? "ring-2 ring-gold ring-offset-2 ring-offset-raised"
                : "opacity-80 hover:scale-110 hover:opacity-100",
            )}
          >
            <span className={cn("h-5 w-5 rounded-full shadow-inner", acc.swatch)} />
          </button>
        );
      })}
    </div>
  );
}

function IconPickerGrid({
  value,
  accent,
  onChange,
}: {
  value?: DailyBiasIconId;
  accent?: DailyBiasAccentId;
  onChange: (next: DailyBiasIconId) => void;
}) {
  const acc = DAILY_BIAS_ACCENTS[accent ?? "gold"];
  return (
    <div className="grid grid-cols-6 gap-2" role="radiogroup" aria-label="Category icon">
      {DAILY_BIAS_ICON_LIST.map((item) => {
        const active = (value ?? "spark") === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={item.label}
            title={item.label}
            onClick={() => {
              haptic.selection();
              onChange(item.id);
            }}
            className={cn(
              "grid h-11 place-items-center rounded-xl border outline-none transition-all active:scale-95 focus-visible:ring-2 focus-visible:ring-gold/60",
              active
                ? cn("border-gold/60 shadow-sm", acc.iconBg, acc.iconText)
                : "border-line/70 bg-surface/70 text-muted hover:border-line-strong hover:text-ink dark:bg-white/[0.03]",
            )}
          >
            <DailyBiasIcon id={item.id} className="h-[18px] w-[18px]" />
          </button>
        );
      })}
    </div>
  );
}

function OptionListEditor({
  title,
  subtitle,
  options,
  onChange,
  forbidLabel,
  defaultId,
  onDefaultChange,
  allowAdd = true,
  allowColor = true,
  categoryIdForHistory,
  historicalReads,
}: {
  title: string;
  subtitle?: string;
  options: DailyBiasOption[];
  onChange: (next: DailyBiasOption[]) => void;
  forbidLabel?: (label: string) => boolean;
  defaultId?: string;
  onDefaultChange?: (id: string | undefined) => void;
  allowAdd?: boolean;
  allowColor?: boolean;
  categoryIdForHistory?: string;
  historicalReads?: Array<DailyBiasRead | null | undefined>;
}) {
  const [draftLabel, setDraftLabel] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");
  const [editingColor, setEditingColor] = useState<DailyBiasAccentId | undefined>(undefined);
  const [confirmDeleteOpt, setConfirmDeleteOpt] = useState<{ opt: DailyBiasOption; usedCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const addOption = () => {
    const clean = draftLabel.trim();
    if (!clean) return;
    if (forbidLabel?.(clean)) {
      setError("1M is reserved exclusively for Small SMT.");
      return;
    }
    setError(null);
    haptic.selection();
    onChange([
      ...options,
      {
        id: uid("opt"),
        label: clean,
        enabled: true,
        builtIn: false,
      },
    ]);
    setDraftLabel("");
  };

  const commitEdit = (id: string) => {
    const clean = editingText.trim();
    if (clean && !forbidLabel?.(clean)) {
      onChange(
        options.map((o) =>
          o.id === id
            ? {
                ...o,
                label: clean,
                shortLabel: undefined,
                color: editingColor,
              }
            : o,
        ),
      );
    }
    setEditingId(null);
    setEditingText("");
    setEditingColor(undefined);
  };

  const requestDelete = (opt: DailyBiasOption) => {
    const usedCount = categoryIdForHistory
      ? countOptionHistoryUsage(categoryIdForHistory, opt.id, historicalReads)
      : 0;
    if (usedCount > 0) {
      setConfirmDeleteOpt({ opt, usedCount });
      return;
    }
    onChange(options.filter((o) => o.id !== opt.id));
  };

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= options.length) return;
    const copy = [...options];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item!);
    onChange(copy);
  };

  return (
    <div className="space-y-2">
      <div>
        <p className="text-[13px] font-semibold text-muted">{title}</p>
        {subtitle && <p className="mt-0.5 text-[13px] text-faint">{subtitle}</p>}
      </div>

      <AnimatePresence initial={false}>
        {confirmDeleteOpt && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="space-y-2.5 rounded-2xl border border-loss/40 bg-loss/[0.08] p-3.5"
          >
            <p className="text-[14px] font-medium text-ink">
              Delete &ldquo;{confirmDeleteOpt.opt.label}&rdquo;?
            </p>
            <p className="text-[13px] text-muted">
              Used in {confirmDeleteOpt.usedCount} saved {confirmDeleteOpt.usedCount === 1 ? "entry" : "entries"}. Past journal entries keep their saved label and remain readable.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpt(null)}
                className="min-h-[44px] rounded-xl px-4 text-[14px] font-medium text-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  onChange(options.filter((o) => o.id !== confirmDeleteOpt.opt.id));
                  setConfirmDeleteOpt(null);
                }}
                className="min-h-[44px] rounded-xl bg-loss px-4 text-[14px] font-semibold text-white"
              >
                Delete option
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="divide-y divide-line-soft/80 overflow-hidden rounded-[18px] border border-line/80 bg-surface/80 dark:bg-white/[0.025]">
        {options.map((opt, idx) => (
          <div key={opt.id} className="flex min-h-[48px] items-center gap-2.5 px-3.5 py-2">
            <button
              type="button"
              role="switch"
              aria-checked={opt.enabled}
              aria-label={`Toggle ${opt.label}`}
              onClick={() => {
                haptic.selection();
                onChange(options.map((o) => (o.id === opt.id ? { ...o, enabled: !o.enabled } : o)));
              }}
              className={cn(
                "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-gold/60",
                opt.enabled ? "bg-gold-strong" : "bg-ink/[0.16] dark:bg-white/[0.14]",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                  opt.enabled && "translate-x-5",
                )}
              />
            </button>

            <div className="min-w-0 flex-1">
              {editingId === opt.id ? (
                <div className="space-y-2.5 py-1">
                  <div className="flex items-center gap-2">
                    <input
                      autoFocus
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitEdit(opt.id);
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      placeholder="Option label"
                      className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-gold/55 bg-raised px-3 text-[15px] font-medium text-ink outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => commitEdit(opt.id)}
                      className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-4 text-[14px] font-semibold text-on-gold"
                    >
                      Save
                    </button>
                  </div>
                  {allowColor && (
                    <div className="space-y-1.5">
                      <span className="text-[13px] text-faint">Optional accent color</span>
                      <ColorPickerRow value={editingColor} onChange={setEditingColor} allowNone />
                    </div>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(opt.id);
                    setEditingText(opt.label);
                    setEditingColor(opt.color);
                  }}
                  title="Tap to rename or set color"
                  className="flex min-h-[44px] w-full items-center gap-2 text-left outline-none focus-visible:text-gold"
                >
                  {opt.color && (
                    <span
                      className={cn("h-2.5 w-2.5 shrink-0 rounded-full", DAILY_BIAS_ACCENTS[opt.color].swatch)}
                      aria-hidden
                    />
                  )}
                  <span
                    className={cn(
                      "block truncate text-[15px] font-medium transition-colors hover:text-gold-deep dark:hover:text-gold",
                      opt.enabled ? "text-ink" : "text-faint line-through",
                    )}
                  >
                    {opt.label}
                  </span>
                </button>
              )}
            </div>

            {onDefaultChange && opt.enabled && editingId !== opt.id && (
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  onDefaultChange(defaultId === opt.id ? undefined : opt.id);
                }}
                className={cn(
                  "min-h-[36px] shrink-0 rounded-full px-3 text-[13px] font-medium transition-colors",
                  defaultId === opt.id
                    ? "bg-gold/18 text-gold-deep dark:text-gold"
                    : "text-faint hover:bg-ink/[0.06] hover:text-ink",
                )}
              >
                {defaultId === opt.id ? "Default" : "Set default"}
              </button>
            )}

            {editingId !== opt.id && (
              <div className="flex shrink-0 items-center">
                <ActionIconButton label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)}>
                  <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 10l4-4 4 4" />
                  </svg>
                </ActionIconButton>
                <ActionIconButton label="Move down" disabled={idx === options.length - 1} onClick={() => move(idx, 1)}>
                  <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 6l4 4 4-4" />
                  </svg>
                </ActionIconButton>
                <ActionIconButton label={`Delete ${opt.label}`} danger onClick={() => requestDelete(opt)}>
                  <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                  </svg>
                </ActionIconButton>
              </div>
            )}
          </div>
        ))}

        {allowAdd && (
          <div className="flex items-center gap-2 px-3.5 py-2">
            <input
              value={draftLabel}
              onChange={(e) => {
                setDraftLabel(e.target.value);
                if (error) setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addOption();
                }
              }}
              placeholder="Add option…"
              maxLength={40}
              className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
            />
            <button
              type="button"
              disabled={!draftLabel.trim()}
              onClick={addOption}
              className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-4 text-[14px] font-semibold text-on-gold transition-all hover:brightness-110 active:scale-95 disabled:opacity-35"
            >
              Add
            </button>
          </div>
        )}
      </div>
      {error && <p className="px-1 text-[13px] text-loss">{error}</p>}
    </div>
  );
}

function SubPartsEditor({
  categoryId,
  groups,
  onChange,
  historicalReads,
}: {
  categoryId: string;
  groups: DailyBiasOptionGroup[];
  onChange: (next: DailyBiasOptionGroup[]) => void;
  historicalReads?: Array<DailyBiasRead | null | undefined>;
}) {
  const [newGroupName, setNewGroupName] = useState("");

  const addGroup = () => {
    const clean = newGroupName.trim();
    if (!clean) return;
    haptic.selection();
    onChange([
      ...groups,
      {
        id: uid("grp"),
        name: clean,
        select: "multi",
        options: [],
      },
    ]);
    setNewGroupName("");
  };

  const updateGroup = (groupId: string, patch: Partial<DailyBiasOptionGroup>) => {
    onChange(groups.map((g) => (g.id === groupId ? { ...g, ...patch } : g)));
  };

  const toggleStateGroup = (group: DailyBiasOptionGroup) => {
    haptic.selection();
    if (group.stateOptions && group.stateOptions.length > 0) {
      updateGroup(group.id, { stateOptions: undefined });
    } else {
      updateGroup(group.id, {
        stateOptions: [
          { id: uid("st"), label: "Swept", enabled: true, color: "emerald" },
          { id: uid("st"), label: "Unswept", enabled: true, color: "slate" },
          { id: uid("st"), label: "Developing", enabled: true, color: "amber" },
        ],
      });
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[13px] font-semibold text-muted">Sub-parts</p>
        <p className="mt-0.5 text-[13px] text-faint">
          Organise options into grouped sections (single or multi-select) with optional per-option states.
        </p>
      </div>

      {groups.map((group) => {
        const hasStates = Boolean(group.stateOptions && group.stateOptions.length > 0);
        return (
          <div
            key={group.id}
            className="space-y-3 rounded-[18px] border border-line/80 bg-raised/90 p-3.5 dark:bg-white/[0.025]"
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={group.name}
                onChange={(e) => updateGroup(group.id, { name: e.target.value })}
                placeholder="Sub-part name"
                maxLength={40}
                className="min-h-[44px] min-w-[10rem] flex-1 rounded-xl border border-line/80 bg-surface px-3 text-[15px] font-semibold text-ink outline-none focus:border-gold/55"
              />
              <div className="inline-flex rounded-xl bg-ink/[0.06] p-1 dark:bg-white/[0.06]">
                {(
                  [
                    ["single", "Single"],
                    ["multi", "Multi"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      updateGroup(group.id, { select: mode });
                    }}
                    className={cn(
                      "min-h-[36px] rounded-lg px-3 text-[13px] font-semibold transition-colors",
                      group.select === mode
                        ? "bg-surface text-ink shadow-sm dark:bg-white/[0.14]"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <ActionIconButton
                label={`Delete sub-part ${group.name}`}
                danger
                onClick={() => onChange(groups.filter((g) => g.id !== group.id))}
              >
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
                  <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
                </svg>
              </ActionIconButton>
            </div>

            <OptionListEditor
              title="Options"
              options={group.options}
              categoryIdForHistory={categoryId}
              historicalReads={historicalReads}
              onChange={(nextOpts) => updateGroup(group.id, { options: nextOpts })}
            />

            <div className="flex items-center justify-between gap-3 rounded-xl bg-ink/[0.03] px-3 py-2 dark:bg-white/[0.03]">
              <div>
                <p className="text-[14px] font-medium text-ink">Per-option state</p>
                <p className="text-[13px] text-faint">e.g. Swept / Unswept / Developing</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={hasStates}
                aria-label={`Toggle per-option state for ${group.name}`}
                onClick={() => toggleStateGroup(group)}
                className={cn(
                  "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-gold/60",
                  hasStates ? "bg-gold-strong" : "bg-ink/[0.16] dark:bg-white/[0.14]",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                    hasStates && "translate-x-5",
                  )}
                />
              </button>
            </div>

            {hasStates && group.stateOptions && (
              <OptionListEditor
                title="State choices"
                options={group.stateOptions}
                onChange={(nextStates) => updateGroup(group.id, { stateOptions: nextStates })}
              />
            )}
          </div>
        );
      })}

      <div className="flex items-center gap-2 rounded-[18px] border border-dashed border-line-strong/80 bg-surface/50 px-3.5 py-2">
        <input
          value={newGroupName}
          onChange={(e) => setNewGroupName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addGroup();
            }
          }}
          placeholder="Add sub-part (e.g. Levels, Triggers)…"
          maxLength={40}
          className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-faint"
        />
        <button
          type="button"
          disabled={!newGroupName.trim()}
          onClick={addGroup}
          className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-4 text-[14px] font-semibold text-on-gold disabled:opacity-35"
        >
          + Sub-part
        </button>
      </div>
    </div>
  );
}

function SummaryFieldsEditor({
  fields,
  onChange,
}: {
  fields: DailyBiasSummaryFieldConfig[];
  onChange: (next: DailyBiasSummaryFieldConfig[]) => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState("");

  const commitEdit = (id: string) => {
    const clean = editingText.trim();
    if (clean) {
      onChange(fields.map((f) => (f.id === id ? { ...f, label: clean } : f)));
    }
    setEditingId(null);
    setEditingText("");
  };

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= fields.length) return;
    const copy = [...fields];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item!);
    onChange(copy.map((f, i) => ({ ...f, order: i })));
  };

  return (
    <div className="space-y-3">
      <div>
        <p className="text-[13px] font-semibold text-muted">Summary layout</p>
        <p className="mt-0.5 text-[13px] text-faint">
          Tap any label to rename how it appears when collapsed. Empty items stay hidden automatically.
        </p>
      </div>

      <div className="divide-y divide-line-soft/80 overflow-hidden rounded-[18px] border border-line/80 bg-surface/80 dark:bg-white/[0.025]">
        {fields.map((f, idx) => (
          <div key={f.id} className="flex min-h-[48px] items-center gap-3 px-3.5 py-2">
            <button
              type="button"
              role="switch"
              aria-checked={f.enabled}
              aria-label={`Show ${f.label} in summary`}
              onClick={() => {
                haptic.selection();
                onChange(fields.map((x) => (x.id === f.id ? { ...x, enabled: !x.enabled } : x)));
              }}
              className={cn(
                "relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-gold/60",
                f.enabled ? "bg-gold-strong" : "bg-ink/[0.16] dark:bg-white/[0.14]",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow-sm transition-transform duration-200",
                  f.enabled && "translate-x-5",
                )}
              />
            </button>

            <div className="min-w-0 flex-1">
              {editingId === f.id ? (
                <input
                  autoFocus
                  value={editingText}
                  onChange={(e) => setEditingText(e.target.value)}
                  onBlur={() => commitEdit(f.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitEdit(f.id);
                    if (e.key === "Escape") setEditingId(null);
                  }}
                  maxLength={36}
                  className="min-h-[44px] w-full rounded-xl border border-gold/55 bg-raised px-3 text-[15px] font-medium text-ink outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(f.id);
                    setEditingText(f.label);
                  }}
                  className={cn(
                    "flex min-h-[44px] w-full items-center truncate text-left text-[15px] font-medium transition-colors hover:text-gold-deep dark:hover:text-gold",
                    f.enabled ? "text-ink" : "text-faint line-through",
                  )}
                >
                  {f.label}
                </button>
              )}
            </div>

            <div className="flex shrink-0 items-center">
              <ActionIconButton label="Move up" disabled={idx === 0} onClick={() => move(idx, -1)}>
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 10l4-4 4 4" />
                </svg>
              </ActionIconButton>
              <ActionIconButton label="Move down" disabled={idx === fields.length - 1} onClick={() => move(idx, 1)}>
                <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 6l4 4 4-4" />
                </svg>
              </ActionIconButton>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function DailyBiasCustomizer({
  open,
  onClose,
  config,
  onSave,
  mode = "modal",
  historicalReads,
}: {
  open: boolean;
  onClose: () => void;
  config: DailyBiasConfig;
  onSave: (next: DailyBiasConfig) => void;
  mode?: "modal" | "inline";
  historicalReads?: Array<DailyBiasRead | null | undefined>;
}) {
  const reduce = useReducedMotion();
  const resolved = useMemo(() => resolveDailyBiasConfig(config), [config]);
  const [tab, setTab] = useState<CustomizerTab>("categories");
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);
  const [newCatName, setNewCatName] = useState("");
  const [newCatIcon, setNewCatIcon] = useState<DailyBiasIconId>("spark");
  const [newCatAccent, setNewCatAccent] = useState<DailyBiasAccentId>("gold");
  const [newCatTier, setNewCatTier] = useState<DailyBiasTier>("quick");
  const [addingCat, setAddingCat] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmDeleteCat, setConfirmDeleteCat] = useState<{ cat: DailyBiasCategoryConfig; usedCount: number } | null>(
    null,
  );

  // Esc closes inline sheet
  useEffect(() => {
    if (!open || mode !== "inline") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, mode, onClose]);

  const commit = (patch: Partial<DailyBiasConfig>) => {
    onSave({
      ...resolved,
      ...patch,
      schemaVersion: 2,
      updatedAt: Date.now(),
    });
  };

  const updateCategory = (id: string, patch: Partial<DailyBiasCategoryConfig>) => {
    commit({
      categories: resolved.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const handleReorderCategories = (nextOrder: DailyBiasCategoryConfig[]) => {
    commit({
      categories: nextOrder.map((c, i) => ({ ...c, order: i })),
    });
  };

  const moveCategory = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= resolved.categories.length) return;
    const copy = [...resolved.categories];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item!);
    handleReorderCategories(copy);
  };

  const addCustomCategory = () => {
    const name = newCatName.trim();
    if (!name) return;
    haptic.selection();
    const id = uid("cat");
    const nextCat: DailyBiasCategoryConfig = {
      id,
      label: name,
      icon: newCatIcon,
      accentColor: newCatAccent,
      tier: newCatTier,
      order: resolved.categories.length,
      builtIn: false,
      kind: "multi",
      showInSummary: true,
      groups: [
        {
          id: uid("grp"),
          name: "Options",
          select: "multi",
          options: [],
        },
      ],
    };
    commit({ categories: [...resolved.categories, nextCat] });
    setNewCatName("");
    setAddingCat(false);
    setExpandedCatId(id);
  };

  const deleteCategoryNow = (cat: DailyBiasCategoryConfig) => {
    haptic.selection();
    const nextDeleted = cat.builtIn
      ? [...new Set([...(resolved.deletedCategoryIds ?? []), cat.id])]
      : resolved.deletedCategoryIds;
    commit({
      categories: resolved.categories.filter((c) => c.id !== cat.id).map((c, i) => ({ ...c, order: i })),
      deletedCategoryIds: nextDeleted,
    });
    setConfirmDeleteCat(null);
    setExpandedCatId(null);
  };

  const requestDeleteCategory = (cat: DailyBiasCategoryConfig) => {
    const usedCount = countCategoryHistoryUsage(cat.id, historicalReads);
    if (usedCount > 0) {
      setConfirmDeleteCat({ cat, usedCount });
      return;
    }
    deleteCategoryNow(cat);
  };

  const restoreCategoryDefault = (id: string) => {
    const def = resolveDailyBiasConfig(null).categories.find((c) => c.id === id);
    if (!def) return;
    haptic.selection();
    updateCategory(id, {
      label: def.label,
      description: def.description,
      icon: def.icon,
      accentColor: def.accentColor,
      tier: def.tier,
      showInSummary: def.showInSummary,
      options: def.options,
      defaultOptionId: def.defaultOptionId,
    });
  };

  const confirmRestoreAllDefaults = () => {
    haptic.selection();
    onSave({ ...resolveDailyBiasConfig(null), updatedAt: Date.now() });
    setExpandedCatId(null);
    setConfirmResetOpen(false);
  };

  const sheetBody = (
    <div style={DAILY_BIAS_FONT_STYLE} className="flex flex-col">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 border-b border-line-soft/80 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-ink">Customise Daily Bias</h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Past entries keep their saved labels even if you rename or delete items.
          </p>
        </div>
        <button
          type="button"
          aria-label="Close customiser"
          onClick={() => {
            haptic.selection();
            onClose();
          }}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line/80 bg-surface/85 text-ink outline-none transition-transform hover:scale-105 active:scale-95 focus-visible:ring-2 focus-visible:ring-gold/60 dark:bg-white/[0.06]"
        >
          <IconClose />
        </button>
      </header>

      {/* Segmented Tabs */}
      <div className="border-b border-line-soft/80 px-5 py-3">
        <div
          className="grid grid-cols-4 rounded-[14px] bg-ink/[0.05] p-1 dark:bg-white/[0.06]"
          role="tablist"
          aria-label="Customiser sections"
        >
          {(
            [
              ["categories", "Categories"],
              ["smt", "SMT"],
              ["anchors", "Anchors"],
              ["summary", "Summary"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                haptic.selection();
                setTab(id);
              }}
              className={cn(
                "relative z-10 min-h-[40px] rounded-[10px] text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold/60",
                tab === id ? "text-on-gold" : "text-muted hover:text-ink",
              )}
            >
              {tab === id && (
                <motion.span
                  layoutId={`db-cust-tab-${mode}`}
                  transition={reduce ? { duration: 0.12 } : SPRING_SEGMENT}
                  className="absolute inset-0 -z-10 rounded-[10px] bg-gradient-to-b from-gold-strong to-gold-deep shadow-[0_3px_10px_-4px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.25)]"
                />
              )}
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div
        className={cn(
          "flex-1 space-y-4 overflow-y-auto px-5 py-4",
          mode === "inline" ? "max-h-[34rem]" : "max-h-[60dvh]",
        )}
      >
        {/* Confirm Delete Category Warning */}
        <AnimatePresence initial={false}>
          {confirmDeleteCat && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-2.5 rounded-[18px] border border-loss/40 bg-loss/[0.08] p-4"
            >
              <p className="text-[15px] font-semibold text-ink">
                Delete &ldquo;{confirmDeleteCat.cat.label}&rdquo;?
              </p>
              <p className="text-[13px] text-muted">
                This category appears in {confirmDeleteCat.usedCount} saved{" "}
                {confirmDeleteCat.usedCount === 1 ? "entry" : "entries"}. Historical entries will stay readable using their saved label snapshots.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCat(null)}
                  className="min-h-[44px] rounded-xl px-4 text-[14px] font-medium text-muted hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => deleteCategoryNow(confirmDeleteCat.cat)}
                  className="min-h-[44px] rounded-xl bg-loss px-4 text-[14px] font-semibold text-white"
                >
                  Delete category
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Confirm Reset to Defaults Sheet */}
        <AnimatePresence initial={false}>
          {confirmResetOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="space-y-3 rounded-[18px] border border-gold/45 bg-gold/[0.09] p-4"
            >
              <p className="text-[15px] font-semibold text-ink">Reset Daily Bias to defaults?</p>
              <p className="text-[13px] text-muted">
                Built-in categories, order, icons, and options will be restored. Custom categories will be removed from the picker, while past journal entries remain readable.
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="min-h-[44px] rounded-xl px-4 text-[14px] font-medium text-muted hover:text-ink"
                >
                  Keep mine
                </button>
                <button
                  type="button"
                  onClick={confirmRestoreAllDefaults}
                  className="min-h-[44px] rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-4 text-[14px] font-semibold text-on-gold"
                >
                  Reset defaults
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {tab === "categories" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-muted">
                Drag to reorder, or tap any category to edit its icon, color, and sub-parts.
              </p>
              <motion.button
                type="button"
                whileTap={reduce ? undefined : { scale: 0.97 }}
                transition={SPRING_PRESS}
                onClick={() => {
                  haptic.selection();
                  setAddingCat((v) => !v);
                }}
                className="min-h-[44px] shrink-0 rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-4 text-[14px] font-semibold text-on-gold shadow-[0_4px_12px_-5px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.28)] transition-all hover:brightness-110"
              >
                {addingCat ? "Cancel" : "+ New category"}
              </motion.button>
            </div>

            <AnimatePresence initial={false}>
              {addingCat && (
                <motion.div
                  key="add-cat"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1, transition: reduce ? { duration: 0.14 } : SPRING_PANEL }}
                  exit={{ height: 0, opacity: 0, transition: { duration: 0.16 } }}
                  className="overflow-hidden"
                >
                  <div className="space-y-3.5 rounded-[20px] border border-gold/40 bg-surface/90 p-4 dark:bg-white/[0.03]">
                    <p className="text-[15px] font-semibold tracking-[-0.015em] text-ink">New category</p>
                    <input
                      autoFocus
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") addCustomCategory();
                      }}
                      placeholder="e.g. News Catalyst, Orderflow, HTF Levels…"
                      maxLength={40}
                      className="min-h-[44px] w-full rounded-xl border border-line bg-raised px-3.5 text-[15px] text-ink outline-none focus:border-gold/60"
                    />

                    <div className="space-y-2">
                      <span className="text-[13px] font-medium text-muted">Icon</span>
                      <IconPickerGrid value={newCatIcon} accent={newCatAccent} onChange={setNewCatIcon} />
                    </div>

                    <div className="space-y-2">
                      <span className="text-[13px] font-medium text-muted">Accent color</span>
                      <ColorPickerRow
                        value={newCatAccent}
                        onChange={(c) => setNewCatAccent(c ?? "gold")}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[13px] font-medium text-muted">Placement</span>
                      <div className="inline-flex rounded-xl bg-ink/[0.06] p-1 dark:bg-white/[0.06]">
                        {TIERS.filter((t) => t.id !== "hidden").map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setNewCatTier(t.id)}
                            className={cn(
                              "min-h-[36px] rounded-lg px-3 text-[13px] font-semibold transition-colors",
                              newCatTier === t.id
                                ? "bg-surface text-ink shadow-sm dark:bg-white/[0.14]"
                                : "text-muted hover:text-ink",
                            )}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAddingCat(false)}
                        className="min-h-[44px] rounded-xl px-4 text-[14px] font-medium text-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!newCatName.trim()}
                        onClick={addCustomCategory}
                        className="min-h-[44px] rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-5 text-[14px] font-semibold text-on-gold disabled:opacity-35"
                      >
                        Create category
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <Reorder.Group
              axis="y"
              values={resolved.categories}
              onReorder={handleReorderCategories}
              className="space-y-2"
            >
              {resolved.categories.map((cat, idx) => {
                const isOpen = expandedCatId === cat.id;
                const acc = DAILY_BIAS_ACCENTS[cat.accentColor ?? "gold"];
                return (
                  <Reorder.Item
                    key={cat.id}
                    value={cat}
                    layout="position"
                    whileDrag={
                      reduce
                        ? undefined
                        : {
                            scale: 1.02,
                            zIndex: 30,
                            boxShadow:
                              "0 18px 36px -12px rgba(0,0,0,0.48), 0 0 0 1px rgba(216,179,106,0.45)",
                          }
                    }
                    transition={
                      reduce
                        ? { duration: 0.1 }
                        : {
                            layout: { type: "spring", stiffness: 420, damping: 32, mass: 0.8 },
                            scale: { type: "spring", stiffness: 450, damping: 28 },
                          }
                    }
                    className={cn(
                      "relative overflow-hidden rounded-[18px] border bg-surface/85 transition-colors dark:bg-white/[0.03]",
                      isOpen ? "border-gold/45 shadow-sm" : "border-line/80",
                    )}
                  >
                    <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        {/* Drag handle */}
                        <span
                          aria-hidden
                          title="Drag to reorder"
                          className="grid h-9 w-6 shrink-0 cursor-grab place-items-center text-faint active:cursor-grabbing"
                        >
                          <svg viewBox="0 0 12 16" className="h-4 w-3" fill="currentColor">
                            <circle cx="3.5" cy="4" r="1.2" />
                            <circle cx="8.5" cy="4" r="1.2" />
                            <circle cx="3.5" cy="8" r="1.2" />
                            <circle cx="8.5" cy="8" r="1.2" />
                            <circle cx="3.5" cy="12" r="1.2" />
                            <circle cx="8.5" cy="12" r="1.2" />
                          </svg>
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            haptic.selection();
                            setExpandedCatId(isOpen ? null : cat.id);
                          }}
                          className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 text-left outline-none focus-visible:text-gold"
                        >
                          <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-[11px]", acc.iconBg, acc.iconText)}>
                            <DailyBiasIcon id={cat.icon} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span
                              className={cn(
                                "block truncate text-[15px] font-semibold tracking-[-0.015em]",
                                cat.tier === "hidden" ? "text-faint line-through" : "text-ink",
                              )}
                            >
                              {cat.label}
                            </span>
                            {cat.id === "large_smt" ? (
                              <span className="block truncate text-[13px] text-faint">HTF · Independent</span>
                            ) : cat.id === "small_smt" ? (
                              <span className="block truncate text-[13px] text-faint">1M · Independent</span>
                            ) : !cat.builtIn ? (
                              <span className="text-[13px] text-faint">
                                {cat.groups?.length
                                  ? `${cat.groups.length} ${cat.groups.length === 1 ? "sub-part" : "sub-parts"}`
                                  : "Custom"}
                              </span>
                            ) : null}
                          </span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1">
                        <div className="inline-flex rounded-xl bg-ink/[0.05] p-0.5 dark:bg-white/[0.06]">
                          {TIERS.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                updateCategory(cat.id, { tier: t.id });
                              }}
                              className={cn(
                                "min-h-[34px] rounded-lg px-2.5 text-[13px] font-semibold transition-colors",
                                cat.tier === t.id
                                  ? "bg-gradient-to-b from-gold-strong to-gold-deep text-on-gold shadow-sm"
                                  : "text-muted hover:text-ink",
                              )}
                            >
                              {t.label}
                            </button>
                          ))}
                        </div>
                        <ActionIconButton label="Move up" disabled={idx === 0} onClick={() => moveCategory(idx, -1)}>
                          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 10l4-4 4 4" />
                          </svg>
                        </ActionIconButton>
                        <ActionIconButton
                          label="Move down"
                          disabled={idx === resolved.categories.length - 1}
                          onClick={() => moveCategory(idx, 1)}
                        >
                          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M4 6l4 4 4-4" />
                          </svg>
                        </ActionIconButton>
                      </div>
                    </div>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{
                            height: "auto",
                            opacity: 1,
                            transition: reduce ? { duration: 0.14 } : SPRING_PANEL,
                          }}
                          exit={{ height: 0, opacity: 0, transition: { duration: 0.16 } }}
                          className="overflow-hidden border-t border-line-soft/80 bg-raised/70 dark:bg-black/20"
                        >
                          <div className="space-y-4 p-4">
                            <div className="space-y-2">
                              <label className="block text-[13px] font-medium text-muted">Category name</label>
                              <input
                                value={cat.label}
                                onChange={(e) => updateCategory(cat.id, { label: e.target.value })}
                                maxLength={40}
                                className="min-h-[44px] w-full rounded-xl border border-line bg-surface px-3.5 text-[15px] font-medium text-ink outline-none focus:border-gold/60"
                              />
                            </div>

                            <div className="space-y-2">
                              <span className="block text-[13px] font-medium text-muted">Icon</span>
                              <IconPickerGrid
                                value={cat.icon}
                                accent={cat.accentColor}
                                onChange={(icon) => updateCategory(cat.id, { icon })}
                              />
                            </div>

                            <div className="space-y-2">
                              <span className="block text-[13px] font-medium text-muted">Accent color</span>
                              <ColorPickerRow
                                value={cat.accentColor}
                                onChange={(accentColor) => updateCategory(cat.id, { accentColor: accentColor ?? "gold" })}
                              />
                            </div>

                            {/* Custom categories support full Sub-parts (groups + per-option states) */}
                            {!cat.builtIn ? (
                              <SubPartsEditor
                                categoryId={cat.id}
                                groups={
                                  cat.groups ??
                                  (cat.options
                                    ? [
                                        {
                                          id: `${cat.id}_default`,
                                          name: "Options",
                                          select: cat.kind === "single" ? "single" : "multi",
                                          options: cat.options,
                                        },
                                      ]
                                    : [])
                                }
                                historicalReads={historicalReads}
                                onChange={(groups) => updateCategory(cat.id, { groups })}
                              />
                            ) : (
                              cat.options && (
                                <OptionListEditor
                                  title="Options"
                                  options={cat.options}
                                  defaultId={cat.defaultOptionId}
                                  categoryIdForHistory={cat.id}
                                  historicalReads={historicalReads}
                                  onDefaultChange={(defaultOptionId) => updateCategory(cat.id, { defaultOptionId })}
                                  onChange={(nextOpts) => updateCategory(cat.id, { options: nextOpts })}
                                />
                              )
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-soft/80 pt-3">
                              <div className="flex items-center gap-1">
                                {cat.builtIn && (
                                  <button
                                    type="button"
                                    onClick={() => restoreCategoryDefault(cat.id)}
                                    className="min-h-[44px] rounded-xl px-3 text-[14px] font-medium text-muted transition-colors hover:text-gold-deep dark:hover:text-gold"
                                  >
                                    Reset category
                                  </button>
                                )}
                                {cat.id !== "htf_bias" && (
                                  <button
                                    type="button"
                                    onClick={() => requestDeleteCategory(cat)}
                                    className="min-h-[44px] rounded-xl px-3 text-[14px] font-medium text-loss transition-colors hover:bg-loss/10"
                                  >
                                    Delete category
                                  </button>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  haptic.selection();
                                  setExpandedCatId(null);
                                }}
                                className="min-h-[44px] rounded-xl px-4 text-[14px] font-semibold text-gold-deep hover:bg-gold/10 dark:text-gold"
                              >
                                Done
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </Reorder.Item>
                );
              })}
            </Reorder.Group>
          </div>
        )}

        {tab === "smt" && (
          <div className="space-y-5">
            <OptionListEditor
              title="Large SMT Timeframes"
              subtitle="1M is reserved exclusively for Small SMT."
              options={resolved.largeSmtTimeframes}
              forbidLabel={(l) => l.trim().toUpperCase() === "1M"}
              allowColor={false}
              onChange={(largeSmtTimeframes) => commit({ largeSmtTimeframes })}
            />
            <OptionListEditor
              title="SMT Comparison Pairs"
              subtitle="Quick-select correlated pairs. Custom Pair input is always available."
              options={resolved.smtPairs}
              defaultId={resolved.defaultSmtPairId}
              allowColor={false}
              onDefaultChange={(defaultSmtPairId) => commit({ defaultSmtPairId })}
              onChange={(smtPairs) => commit({ smtPairs })}
            />
          </div>
        )}

        {tab === "anchors" && (
          <div className="space-y-5">
            <OptionListEditor
              title="1st P.FVG Session Anchors"
              subtitle="Default is 9:30 NY Open (1m)."
              options={resolved.firstPfvgAnchors}
              defaultId={resolved.defaultFirstPfvgAnchorId}
              allowColor={false}
              onDefaultChange={(defaultFirstPfvgAnchorId) => commit({ defaultFirstPfvgAnchorId })}
              onChange={(firstPfvgAnchors) => commit({ firstPfvgAnchors })}
            />
            <OptionListEditor
              title="NY Manipulation Targets"
              options={resolved.manipulationTargets}
              allowColor={false}
              onChange={(manipulationTargets) => commit({ manipulationTargets })}
            />
            <OptionListEditor
              title="NY Manipulation Observed Status"
              options={resolved.manipulationStatuses}
              onChange={(manipulationStatuses) => commit({ manipulationStatuses })}
            />
            <OptionListEditor
              title="Liquidity Sweep Statuses"
              options={resolved.liquidityStatuses}
              onChange={(liquidityStatuses) => commit({ liquidityStatuses })}
            />
          </div>
        )}

        {tab === "summary" && (
          <SummaryFieldsEditor
            fields={resolved.summaryFields ?? defaultSummaryFields()}
            onChange={(summaryFields) => commit({ summaryFields })}
          />
        )}
      </div>

      {/* Footer */}
      <footer className="flex items-center justify-between gap-3 border-t border-line-soft/80 px-5 py-3">
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setConfirmResetOpen(true);
          }}
          className="min-h-[44px] rounded-xl px-3.5 text-[14px] font-medium text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink dark:hover:bg-white/[0.06]"
        >
          Reset to defaults
        </button>
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            onClose();
          }}
          className="inline-flex min-h-[44px] items-center justify-center rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-6 text-[15px] font-semibold text-on-gold shadow-[0_6px_14px_-6px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.28)] transition-all hover:brightness-110 active:scale-[0.97]"
        >
          Done
        </button>
      </footer>
    </div>
  );

  if (mode === "inline") {
    return (
      <AnimatePresence initial={false}>
        {open && (
          <motion.section
            key="inline-customizer-sheet"
            aria-label="Customise Daily Bias"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.985 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.985 }}
            transition={reduce ? { duration: 0.14 } : SPRING_PANEL}
            style={WEBKIT_BLUR_XL}
            className="relative overflow-hidden rounded-[22px] border border-gold/30 bg-raised/95 shadow-[0_18px_40px_-16px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-xl dark:bg-[#16161c]/95"
          >
            {sheetBody}
          </motion.section>
        )}
      </AnimatePresence>
    );
  }

  return (
    <Modal open={open} onClose={onClose} size="lg" label="Customise Daily Bias">
      {sheetBody}
    </Modal>
  );
}
