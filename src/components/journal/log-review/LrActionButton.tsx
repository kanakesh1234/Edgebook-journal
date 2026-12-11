"use client";

import type { ReactNode } from "react";
import { usePaletteOverride } from "./usePaletteOverride";
import "./tokens.css";

export function LrActionButton({
  children,
  disabled,
  loading,
  success,
  shortcut = true,
  onClick,
  onDisabledClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  loading?: boolean;
  success?: boolean;
  shortcut?: boolean;
  onClick: () => void;
  onDisabledClick?: () => void;
}) {
  const { palette, grayscale } = usePaletteOverride();
  const inactive = Boolean(disabled || loading);

  return (
    <span
      className="lr-scope inline-flex"
      data-lr-palette={palette}
      data-lr-gray={grayscale ? "1" : undefined}
    >
      <button
        type="button"
        aria-disabled={inactive || undefined}
        onClick={() => {
          if (loading) return;
          if (disabled) {
            onDisabledClick?.();
            return;
          }
          onClick();
        }}
        className="lr-cta inline-flex min-h-[42px] items-center justify-center gap-2 rounded-full px-5 text-[14px] font-semibold tracking-[-0.01em] transition-all duration-150 active:scale-[0.98]"
        data-inactive={inactive ? "true" : undefined}
        data-success={success ? "true" : undefined}
      >
        {loading && (
          <span
            className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
            aria-hidden
          />
        )}
        <span>{success ? "Saved" : children}</span>
        {shortcut && !loading && !success && (
          <kbd className="hidden rounded bg-black/15 px-1.5 py-0.5 font-mono text-[10.5px] font-medium opacity-75 sm:inline">
            ⌘↵
          </kbd>
        )}
      </button>
    </span>
  );
}
