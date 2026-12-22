"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type {
  PlaybookRule,
  PlaybookRuleCategory,
  PlaybookSetup,
  PlaybookStage,
} from "@/lib/types";
import { setupRules, setupStage } from "@/lib/types";
import { haptic } from "@/lib/haptics";
import { uid, cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PlusIcon, TrashIcon } from "@/components/ui/icons";
import { EASE, Sheet, useRetained } from "./lab-ui";
import { PLAYBOOK_COLORS, type PlaybookTemplate } from "./lab-model";

const SPRING_IOS = { type: "spring", stiffness: 460, damping: 36 } as const;

const RULE_CATEGORY_OPTIONS: {
  id: PlaybookRuleCategory;
  label: string;
  dotClass: string;
}[] = [
  { id: "entry", label: "Entry", dotClass: "bg-gold-strong" },
  { id: "management", label: "Manage", dotClass: "bg-sky-400" },
  { id: "exit", label: "Exit", dotClass: "bg-profit" },
];

const EditorSparkGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
    <path d="M8 1.2 9.7 6.3 14.8 8 9.7 9.7 8 14.8 6.3 9.7 1.2 8 6.3 6.3 8 1.2Z" />
  </svg>
);

const STAGE_OPTIONS: { id: PlaybookStage; label: string }[] = [
  { id: "live", label: "Live" },
  { id: "testing", label: "Testing" },
  { id: "archived", label: "Archived" },
];

export function blankSetup(): PlaybookSetup {
  return {
    id: uid("pb"),
    name: "",
    color: PLAYBOOK_COLORS[0].hex,
    stage: "live",
    active: true,
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    rules: [],
    examples: [],
    missedTrades: [],
  };
}

export function setupFromTemplate(t: PlaybookTemplate): PlaybookSetup {
  const now = Date.now();
  const rules: PlaybookRule[] = t.rules.map((r) => ({
    id: uid("r"),
    text: r.text,
    description: r.description,
    category: r.category,
    required: r.required,
  }));
  return {
    id: uid("pb"),
    name: t.name,
    color: t.color,
    stage: "live",
    active: true,
    strategy: t.strategy,
    invalidation: t.invalidation,
    exitRules: t.exitRules,
    minRR: t.minRR,
    sessions: [...t.sessions],
    instruments: [...t.instruments],
    rules,
    entryConditions: rules.map((r) => r.text).join("\n"),
    examples: [],
    missedTrades: [],
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Create / edit a setup in one calm, Apple-style sheet.
 * Empty rules are dropped on save; legacy `entryConditions` and `active` stay in sync,
 * and any existing chart examples / metadata on edited setups are preserved intact.
 */
export function SetupEditorSheet({
  draft,
  isNew,
  formKey,
  onSave,
  onCancel,
}: {
  draft: PlaybookSetup | null;
  isNew: boolean;
  formKey: number;
  onSave: (setup: PlaybookSetup) => void;
  onCancel: () => void;
}) {
  const shown = useRetained(draft);
  const isNewShown = useRef(isNew);
  if (draft) isNewShown.current = isNew;
  const formId = "setup-editor-form";
  const [canSave, setCanSave] = useState(false);

  return (
    <Sheet
      open={!!draft}
      onClose={onCancel}
      label={isNewShown.current ? "New setup" : "Edit setup"}
      footer={
        <>
          <Button
            type="button"
            variant="subtle"
            className="!rounded-full px-4"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            form={formId}
            variant="gold"
            className="!rounded-full px-5"
            disabled={!canSave}
          >
            {isNewShown.current ? "Create setup" : "Save setup"}
          </Button>
        </>
      }
    >
      {shown && (
        <SetupForm
          key={`${shown.id}:${formKey}`}
          formId={formId}
          draft={shown}
          isNew={isNewShown.current}
          onSave={onSave}
          onValid={setCanSave}
        />
      )}
    </Sheet>
  );
}

function SetupForm({
  formId,
  draft,
  isNew,
  onSave,
  onValid,
}: {
  formId: string;
  draft: PlaybookSetup;
  isNew: boolean;
  onSave: (setup: PlaybookSetup) => void;
  onValid: (ok: boolean) => void;
}) {
  const reduce = useReducedMotion();
  const [setup, setSetup] = useState<PlaybookSetup>(() => ({
    ...draft,
    stage: setupStage(draft),
    active: setupStage(draft) !== "archived",
    rules: setupRules(draft),
    examples: draft.examples ?? [],
  }));
  const [focusId, setFocusId] = useState<string | null>(null);

  const rules = setup.rules ?? [];
  const stage = setupStage(setup);
  const canSave = !!setup.name.trim();

  useEffect(() => onValid(canSave), [canSave, onValid]);

  useEffect(() => {
    if (!focusId) return;
    document.getElementById(`rule-${focusId}`)?.focus();
    setFocusId(null);
  }, [focusId, rules.length]);

  const updateRule = (id: string, patch: Partial<PlaybookRule>) =>
    setSetup((s) => ({
      ...s,
      rules: (s.rules ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));

  const addRule = (category: PlaybookRuleCategory = "entry") => {
    const id = uid("r");
    setSetup((s) => ({
      ...s,
      rules: [...(s.rules ?? []), { id, text: "", category, required: true }],
    }));
    setFocusId(id);
  };

  const removeRule = (id: string) =>
    setSetup((s) => ({ ...s, rules: (s.rules ?? []).filter((r) => r.id !== id) }));

  const submit = () => {
    if (!canSave) return;
    const clean = rules.filter((r) => r.text.trim());
    const nextStage = setupStage(setup);
    onSave({
      ...setup,
      name: setup.name.trim(),
      stage: nextStage,
      active: nextStage !== "archived",
      rules: clean,
      entryConditions: clean.map((r) => r.text).join("\n") || undefined,
    });
  };

  return (
    <form
      id={formId}
      className="space-y-6 px-5 pb-8 pt-1.5 sm:px-7"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      onKeyDown={(e) => {
        if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
          e.preventDefault();
          submit();
        }
      }}
    >
      {/* 1. Minimal Header */}
      <header className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border border-gold/35 bg-gold/[0.12] text-gold-deep dark:text-gold">
          <EditorSparkGlyph className="h-4 w-4" />
        </span>
        <h2 className="font-display text-[23px] font-semibold leading-tight tracking-[-0.025em] text-ink">
          {isNew ? "New setup" : "Edit setup"}
        </h2>
      </header>

      {/* 2. Identity Inset Card */}
      <section
        aria-label="Identity"
        className="overflow-hidden rounded-[20px] border border-line bg-surface/90 shadow-panel transition-colors focus-within:border-gold/45"
      >
        <div className="divide-y divide-line-soft">
          {/* Name */}
          <div className="px-4 py-3.5 transition-colors focus-within:bg-gold/[0.03]">
            <label htmlFor="pb-name" className="sr-only">
              Setup name
            </label>
            <input
              id="pb-name"
              type="text"
              autoFocus={isNew}
              placeholder="Setup name"
              value={setup.name}
              onChange={(e) => setSetup({ ...setup, name: e.target.value })}
              className="w-full bg-transparent text-[17px] font-semibold tracking-[-0.018em] text-ink placeholder:font-medium placeholder:text-faint/75 focus:outline-none"
            />
          </div>

          {/* Thesis */}
          <div className="px-4 py-3 transition-colors focus-within:bg-gold/[0.03]">
            <label htmlFor="pb-strategy" className="sr-only">
              Thesis
            </label>
            <textarea
              id="pb-strategy"
              rows={(setup.strategy?.length ?? 0) > 52 ? 2 : 1}
              placeholder="Edge summary"
              value={setup.strategy ?? ""}
              onChange={(e) => setSetup({ ...setup, strategy: e.target.value })}
              className="block w-full resize-none bg-transparent text-[14px] leading-snug text-ink placeholder:text-faint focus:outline-none"
            />
          </div>

          {/* Stage + Accent in one balanced row */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div
              role="radiogroup"
              aria-label="Setup stage"
              className="ap-glass inline-flex items-center gap-0.5 rounded-full border border-line/85 bg-ink/[0.04] p-0.5 dark:border-white/[0.09] dark:bg-white/[0.04]"
            >
              {STAGE_OPTIONS.map((opt) => {
                const active = stage === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => {
                      if (!active) haptic.selection();
                      setSetup((s) => ({ ...s, stage: opt.id, active: opt.id !== "archived" }));
                    }}
                    className={cn(
                      "relative isolate inline-flex h-7 items-center justify-center rounded-full px-3 text-[12px] tracking-[-0.01em] transition-colors duration-200",
                      active ? "font-semibold text-on-gold" : "font-medium text-muted hover:text-ink",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId={`setup-editor-stage-pill-${setup.id}`}
                        transition={reduce ? { duration: 0 } : SPRING_IOS}
                        className="ap-thumb rounded-full"
                      />
                    )}
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>

            <div
              className="flex items-center gap-1.5"
              role="radiogroup"
              aria-label="Setup accent color"
            >
              {PLAYBOOK_COLORS.map((c) => {
                const selected =
                  (setup.color ?? PLAYBOOK_COLORS[0].hex).toLowerCase() === c.hex.toLowerCase();
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={c.label}
                    title={c.label}
                    onClick={() => {
                      haptic.selection();
                      setSetup((s) => ({ ...s, color: c.hex }));
                    }}
                    className={cn(
                      "grid h-7 w-7 place-items-center rounded-full border transition-transform duration-150 active:scale-90",
                      selected
                        ? "border-gold/55 ring-2 ring-gold/30"
                        : "border-transparent hover:scale-105",
                    )}
                  >
                    <span
                      className="h-4 w-4 rounded-full"
                      style={{ backgroundColor: c.hex }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Rules Section */}
      <section aria-label="Rules" className="space-y-2.5">
        <div className="flex items-center justify-between gap-3 px-0.5">
          <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-ink">
            Rules
            {rules.length > 0 && (
              <span className="ml-1.5 font-normal tabular-nums text-faint">{rules.length}</span>
            )}
          </h3>
          <button
            type="button"
            onClick={() => addRule("entry")}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-line bg-surface px-2.5 text-[12px] font-medium text-ink transition-colors hover:border-gold/45 hover:bg-raised active:scale-[0.97]"
          >
            <PlusIcon className="h-3 w-3 text-gold-deep dark:text-gold" />
            Add
          </button>
        </div>

        {rules.length === 0 ? (
          <button
            type="button"
            onClick={() => addRule("entry")}
            className="flex w-full items-center justify-center gap-2 rounded-[20px] border border-dashed border-line-strong/80 bg-surface/55 px-4 py-6 text-[13.5px] font-medium text-muted transition-colors hover:border-gold/45 hover:bg-surface hover:text-ink"
          >
            <PlusIcon className="h-3.5 w-3.5 text-gold-deep dark:text-gold" />
            Add first rule
          </button>
        ) : (
          <div className="overflow-hidden rounded-[20px] border border-line bg-surface/90 shadow-panel">
            <ol className="divide-y divide-line-soft">
              <AnimatePresence initial={false}>
                {rules.map((r, i) => {
                  const cat: PlaybookRuleCategory = r.category ?? "entry";
                  const isRequired = r.required !== false;
                  return (
                    <motion.li
                      key={r.id}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: EASE }}
                      className="group overflow-hidden"
                    >
                      <div className="flex items-start gap-3 px-4 py-3.5 transition-colors focus-within:bg-gold/[0.025]">
                        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink/[0.06] text-[11.5px] font-semibold tabular-nums text-muted dark:bg-white/[0.08]">
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <input
                            id={`rule-${r.id}`}
                            type="text"
                            aria-label={`Rule ${i + 1}`}
                            placeholder="Rule condition"
                            value={r.text}
                            onChange={(e) => updateRule(r.id, { text: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key !== "Enter" || e.metaKey || e.ctrlKey) return;
                              e.preventDefault();
                              const next = rules[i + 1];
                              if (next) document.getElementById(`rule-${next.id}`)?.focus();
                              else if (r.text.trim()) addRule(cat);
                            }}
                            className="w-full bg-transparent text-[14.5px] font-medium leading-snug text-ink placeholder:font-normal placeholder:text-faint/80 focus:outline-none"
                          />
                          <input
                            type="text"
                            aria-label={`Rule ${i + 1} note`}
                            placeholder="Note (optional)"
                            value={r.description ?? ""}
                            onChange={(e) =>
                              updateRule(r.id, { description: e.target.value || undefined })
                            }
                            className="w-full bg-transparent text-[12.5px] text-muted placeholder:text-faint/65 focus:outline-none"
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5">
                            <div className="inline-flex items-center rounded-full border border-line-soft bg-raised/75 p-0.5">
                              {RULE_CATEGORY_OPTIONS.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => updateRule(r.id, { category: opt.id })}
                                  className={cn(
                                    "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                    cat === opt.id
                                      ? "bg-surface text-ink shadow-xs dark:bg-white/[0.1]"
                                      : "text-faint hover:text-muted",
                                  )}
                                >
                                  <span
                                    className={cn("h-1.5 w-1.5 rounded-full", opt.dotClass)}
                                    aria-hidden
                                  />
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              aria-pressed={isRequired}
                              onClick={() => updateRule(r.id, { required: !isRequired })}
                              className={cn(
                                "inline-flex h-6 items-center rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                                isRequired
                                  ? "border-gold/35 bg-gold/[0.1] text-gold-deep dark:text-gold"
                                  : "border-line bg-raised/60 text-muted hover:text-ink",
                              )}
                            >
                              {isRequired ? "Must-have" : "Confluence"}
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove rule ${i + 1}`}
                          onClick={() => removeRule(r.id)}
                          className="-mr-1.5 -mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full text-faint transition-[opacity,background-color,color] hover:bg-loss/10 hover:text-loss focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ol>
          </div>
        )}
      </section>
    </form>
  );
}
