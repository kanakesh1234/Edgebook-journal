"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn, uid } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/lib/store";
import type { PlaybookSetup } from "@/lib/types";
import { nextStrategyColor, strategyColor } from "@/lib/strategies";
import { CheckIcon, ChevronDownIcon, PlusIcon } from "@/components/ui/icons";

interface StrategySelectorProps {
  value: string | null;
  onChange: (strategyId: string | null) => void;
  className?: string;
}

export function StrategySelector({ value, onChange, className }: StrategySelectorProps) {
  const setups = useApp((s) => s.settings.playbook ?? []);
  const saveSetup = useApp((s) => s.saveSetup);

  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState("");
  const [saving, setSaving] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const createInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  // Keep active setups first, preserve stored order.
  const orderedSetups = useMemo(
    () => setups.filter((s) => s.active !== false),
    [setups],
  );

  const selectedSetup = useMemo(
    () => setups.find((s) => s.id === value) ?? null,
    [setups, value],
  );

  // Flat list of navigable menu slots: 0 = "No strategy", 1..N = setups, last = "+ New strategy"
  const totalSlots = 1 + orderedSetups.length + 1;

  // Close popover on outside pointer down or Escape at window level.
  useEffect(() => {
    if (!open) return;

    function handlePointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
        setDraftName("");
      }
    }

    function handleEscape(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        if (creating) {
          setCreating(false);
          setDraftName("");
          setActiveIndex(totalSlots - 1);
        } else {
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [open, creating, totalSlots]);

  useEffect(() => {
    if (creating) {
      requestAnimationFrame(() => createInputRef.current?.focus());
    }
  }, [creating]);

  function openMenu() {
    const currentIdx = selectedSetup
      ? Math.max(0, orderedSetups.findIndex((s) => s.id === selectedSetup.id) + 1)
      : 0;
    setActiveIndex(currentIdx);
    setOpen(true);
  }

  function selectStrategy(id: string | null) {
    haptic.selection();
    onChange(id);
    setOpen(false);
    setCreating(false);
    setDraftName("");
    requestAnimationFrame(() => triggerRef.current?.focus());
  }

  async function commitNewStrategy() {
    const trimmed = draftName.trim();
    if (!trimmed || saving) return;

    // Avoid duplicate names if one already exists.
    const existing = setups.find(
      (s) => s.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      selectStrategy(existing.id);
      return;
    }

    setSaving(true);
    const now = Date.now();
    const setup: PlaybookSetup = {
      id: uid(),
      name: trimmed,
      color: nextStrategyColor(setups),
      active: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    try {
      if (useApp.getState().user) {
        await saveSetup(setup);
      } else {
        const cur = useApp.getState().settings;
        useApp.setState({
          settings: {
            ...cur,
            playbook: [...(cur.playbook ?? []), setup],
          },
        });
      }
      selectStrategy(setup.id);
    } catch (err) {
      console.error("[Backtesting] Failed to create strategy:", err);
      const cur = useApp.getState().settings;
      if (!(cur.playbook ?? []).some((s) => s.id === setup.id)) {
        useApp.setState({
          settings: {
            ...cur,
            playbook: [...(cur.playbook ?? []), setup],
          },
        });
      }
      selectStrategy(setup.id);
    } finally {
      setSaving(false);
    }
  }

  function handleMenuKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (creating) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % totalSlots);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + totalSlots) % totalSlots);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (activeIndex === 0) {
        selectStrategy(null);
      } else if (activeIndex <= orderedSetups.length) {
        const item = orderedSetups[activeIndex - 1];
        if (item) selectStrategy(item.id);
      } else {
        setCreating(true);
      }
    }
  }

  const selectedColor = selectedSetup ? strategyColor(selectedSetup) : null;

  return (
    <div ref={rootRef} className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openMenu();
          }
        }}
        className={cn(
          "eb-interactive eb-focus-ring inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-medium",
          selectedSetup
            ? "bg-[var(--eb-accent-tint)] text-[var(--eb-text-primary)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--eb-accent)_28%,transparent)] hover:bg-[var(--eb-accent-tint-hover)]"
            : "bg-[var(--eb-bg-fill)] text-[var(--eb-text-secondary)] ring-1 ring-inset ring-[var(--eb-hairline)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]",
        )}
      >
        <span
          aria-hidden
          className="h-2 w-2 shrink-0 rounded-full"
          style={{
            backgroundColor: selectedColor ?? "var(--eb-text-tertiary)",
            opacity: selectedColor ? 1 : 0.45,
          }}
        />
        <span className="truncate">
          {selectedSetup ? selectedSetup.name : "No strategy"}
        </span>
        <ChevronDownIcon
          className={cn(
            "h-4 w-4 shrink-0 text-[var(--eb-text-tertiary)] transition-transform duration-200",
            open && "rotate-180",
          )}
          strokeWidth={1.5}
        />
      </button>

      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="Strategy"
          tabIndex={-1}
          onKeyDown={handleMenuKeyDown}
          className="eb-popover-in absolute left-0 top-[calc(100%+8px)] z-40 w-[min(300px,calc(100vw-32px))] rounded-[20px] bg-[var(--eb-bg-elevated)]/92 p-1.5 shadow-[var(--eb-shadow-popover)] ring-1 ring-inset ring-[var(--eb-hairline-strong)] backdrop-blur-2xl sm:left-auto sm:right-0"
        >
          <div className="eb-scroll-mask max-h-[248px] overflow-y-auto">
            {/* First option: No strategy */}
            <button
              type="button"
              role="option"
              aria-selected={!selectedSetup}
              onClick={() => selectStrategy(null)}
              onMouseEnter={() => setActiveIndex(0)}
              className={cn(
                "eb-interactive eb-focus-ring flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13.5px]",
                activeIndex === 0 && "bg-[var(--eb-bg-fill)]",
                !selectedSetup
                  ? "font-medium text-[var(--eb-text-primary)]"
                  : "font-normal text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill)] hover:text-[var(--eb-text-primary)]",
              )}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden
                  className="h-2 w-2 shrink-0 rounded-full bg-[var(--eb-text-tertiary)] opacity-45"
                />
                <span className="truncate">No strategy</span>
              </span>
              {!selectedSetup && (
                <CheckIcon
                  className="eb-check-in h-4 w-4 shrink-0 text-[var(--eb-accent)]"
                  strokeWidth={1.75}
                />
              )}
            </button>

            {orderedSetups.map((setup, idx) => {
              const slotIndex = idx + 1;
              const isSelected = selectedSetup?.id === setup.id;
              const dot = strategyColor(setup);
              return (
                <button
                  key={setup.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => selectStrategy(setup.id)}
                  onMouseEnter={() => setActiveIndex(slotIndex)}
                  className={cn(
                    "eb-interactive eb-focus-ring flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-[10px] px-3 py-2 text-left text-[13.5px]",
                    isSelected
                      ? "bg-[var(--eb-accent-tint)] font-medium text-[var(--eb-text-primary)]"
                      : activeIndex === slotIndex
                        ? "bg-[var(--eb-bg-fill)] font-normal text-[var(--eb-text-primary)]"
                        : "font-normal text-[var(--eb-text-primary)] hover:bg-[var(--eb-bg-fill)]",
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: dot }}
                    />
                    <span className="truncate">{setup.name}</span>
                  </span>
                  {isSelected && (
                    <CheckIcon
                      className="eb-check-in h-4 w-4 shrink-0 text-[var(--eb-accent)]"
                      strokeWidth={1.75}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="my-1 border-t border-[var(--eb-hairline)]" />

          {!creating ? (
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                setCreating(true);
              }}
              onMouseEnter={() => setActiveIndex(totalSlots - 1)}
              className={cn(
                "eb-interactive eb-focus-ring flex min-h-[44px] w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-[13.5px] font-medium text-[var(--eb-accent-text)] hover:bg-[var(--eb-accent-tint)]",
                activeIndex === totalSlots - 1 && "bg-[var(--eb-bg-fill)]",
              )}
            >
              <PlusIcon className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>New strategy</span>
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void commitNewStrategy();
              }}
              className="flex min-h-[44px] items-center gap-2 px-1.5"
            >
              <input
                ref={createInputRef}
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setCreating(false);
                    setDraftName("");
                  }
                }}
                placeholder="Strategy name"
                aria-label="New strategy name"
                maxLength={60}
                disabled={saving}
                className="h-9 min-w-0 flex-1 rounded-[10px] bg-[var(--eb-bg-fill)] px-3 text-[13.5px] text-[var(--eb-text-primary)] placeholder:text-[var(--eb-text-tertiary)] focus:ring-2 focus:ring-[var(--eb-accent)]"
              />
              <button
                type="submit"
                disabled={!draftName.trim() || saving}
                aria-label="Save strategy"
                className="eb-interactive eb-focus-ring flex h-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--eb-accent-tint)] px-3 text-[12.5px] font-medium text-[var(--eb-accent-text)] disabled:opacity-40 hover:bg-[var(--eb-accent-tint-hover)]"
              >
                Add
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
