"use client";

import { useCallback, useEffect, useRef } from "react";

const MARGIN = 6;
const INTERACTIVE_SELECTOR = "button, input, select, textarea, a, [role='menuitem'], [role='menuitemradio'], .tv-menu";

/**
 * Makes a floating bar smoothly movable anywhere inside its parent or across the
 * full viewport (`fullViewport: true`). Supports dragging via both a dedicated grip
 * (`gripProps`) and any non-interactive background surface of the bar (`surfaceProps`).
 */
export function useDraggable(storageKey: string, opts?: { fullViewport?: boolean }) {
  const fullViewport = Boolean(opts?.fullViewport);
  const ref = useRef<HTMLDivElement>(null);
  const pos = useRef({ dx: 0, dy: 0 });
  const drag = useRef<{ sx: number; sy: number; dx: number; dy: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);
  const rafRef = useRef(0);
  const key = `edgebook.tv.pos.${storageKey}`;

  const apply = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--dx", `${pos.current.dx}px`);
    el.style.setProperty("--dy", `${pos.current.dy}px`);
  }, []);

  /** Allowed offset range so the whole bar stays inside the viewport or parent. */
  const bounds = useCallback(() => {
    const el = ref.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const baseL = r.left - pos.current.dx;
    const baseT = r.top - pos.current.dy;
    if (fullViewport) {
      const vw = document.documentElement.clientWidth || window.innerWidth;
      const vh = document.documentElement.clientHeight || window.innerHeight;
      return {
        minX: MARGIN - baseL,
        maxX: vw - MARGIN - baseL - r.width,
        minY: MARGIN - baseT,
        maxY: vh - MARGIN - baseT - r.height,
      };
    }
    const parent = el.offsetParent as HTMLElement | null;
    if (!parent) return null;
    const p = parent.getBoundingClientRect();
    return { minX: p.left - baseL, maxX: p.right - baseL - r.width, minY: p.top - baseT, maxY: p.bottom - baseT - r.height };
  }, [fullViewport]);

  const clamp = useCallback(() => {
    const b = bounds();
    if (!b) return;
    pos.current = {
      dx: Math.min(Math.max(pos.current.dx, Math.min(b.minX, b.maxX)), Math.max(b.minX, b.maxX)),
      dy: Math.min(Math.max(pos.current.dy, Math.min(b.minY, b.maxY)), Math.max(b.minY, b.maxY)),
    };
    apply();
  }, [apply, bounds]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const v = JSON.parse(raw) as { dx: number; dy: number };
        if (Number.isFinite(v.dx) && Number.isFinite(v.dy)) pos.current = v;
      }
    } catch { /* ignore */ }
    apply();
    clamp();
    const parent = fullViewport ? document.documentElement : (ref.current?.offsetParent as HTMLElement | null);
    const ro = parent && typeof ResizeObserver !== "undefined" ? new ResizeObserver(clamp) : null;
    if (parent) ro?.observe(parent);
    window.addEventListener("resize", clamp);
    return () => {
      cancelAnimationFrame(rafRef.current);
      ro?.disconnect();
      window.removeEventListener("resize", clamp);
    };
  }, [key, apply, clamp, fullViewport]);

  const save = () => { try { localStorage.setItem(key, JSON.stringify(pos.current)); } catch { /* ignore */ } };

  const startDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const b = bounds();
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    drag.current = { sx: e.clientX, sy: e.clientY, dx: pos.current.dx, dy: pos.current.dy, ...b };
    ref.current?.classList.add("is-dragging");
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    pos.current = {
      dx: Math.min(Math.max(d.dx + e.clientX - d.sx, d.minX), d.maxX),
      dy: Math.min(Math.max(d.dy + e.clientY - d.sy, d.minY), d.maxY),
    };
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        apply();
      });
    }
  };

  const endDrag = () => {
    if (!drag.current) return;
    drag.current = null;
    ref.current?.classList.remove("is-dragging");
    apply();
    save();
  };

  const resetPos = () => {
    pos.current = { dx: 0, dy: 0 };
    apply();
    save();
  };

  const gripProps = {
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onDoubleClick: resetPos,
    "data-tip": "Drag to move · double-click to reset",
    role: "separator" as const,
    "aria-label": "Move toolbar",
  };

  const surfaceProps = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      e.stopPropagation();
      if ((e.target as HTMLElement | null)?.closest(INTERACTIVE_SELECTOR)) return;
      startDrag(e);
    },
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  };

  return { ref, gripProps, surfaceProps };
}
