"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import { createPortal } from "react-dom";
export { nearestSnapPoint, loupeOffset, isWithinHitArea } from "./mobile-utils";

interface MobileSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  children: React.ReactNode | ((query: string) => React.ReactNode);
}

/**
 * Bottom sheet for mobile / touch interfaces.
 * - Swipe down ≥80px to dismiss
 * - Backdrop tap closes
 * - Escape key closes
 * Only renders the sheet UI on pointer:coarse OR innerWidth ≤820.
 * On desktop it is transparent — callers render their own desktop UI.
 */
export default function MobileSheet({
  open,
  onClose,
  title,
  searchable,
  searchPlaceholder = "Search…",
  children,
}: MobileSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");

  // Swipe-to-dismiss
  const dragY = useRef<number | null>(null);
  const startScrollTop = useRef(0);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    const el = sheetRef.current;
    if (!el) return;
    dragY.current = e.touches[0].clientY;
    startScrollTop.current = el.scrollTop;
  }, []);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const el = sheetRef.current;
    if (!el || dragY.current === null) return;
    const dy = e.touches[0].clientY - dragY.current;
    // Only dismiss-drag when scrolled to top and dragging down
    if (dy > 0 && el.scrollTop <= 0) {
      el.style.transform = `translateY(${dy}px)`;
      el.style.transition = "none";
    }
  }, []);

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    const el = sheetRef.current;
    if (!el || dragY.current === null) return;
    const dy = e.changedTouches[0].clientY - dragY.current;
    el.style.transform = "";
    el.style.transition = "";
    if (dy > 80) onClose();
    dragY.current = null;
  }, [onClose]);

  // Escape key
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  // Reset search when sheet closes
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  // Body scroll lock while open
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const content = typeof children === "function" ? children(query) : children;
  const portalHost = document.querySelector(".tv-root") ?? document.body;

  return createPortal(
    <div
      className="ej-sheet-back"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title ?? "Options"}
    >
      <div
        ref={sheetRef}
        className="ej-sheet"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        role="presentation"
      >
        <div className="ej-sheet-handle" aria-hidden="true" />
        {title && (
          <div
            className="ej-sheet-title"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span>{title}</span>
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              style={{
                display: "grid",
                placeItems: "center",
                width: 36,
                height: 36,
                marginRight: -6,
                borderRadius: 999,
                border: "none",
                background: "var(--ej-fill-1)",
                color: "var(--tv-muted)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 6 6 18" /><path d="m6 6 12 12" />
              </svg>
            </button>
          </div>
        )}
        {searchable && (
          <div style={{ padding: "0 12px 8px" }}>
            <input
              className="ej-sheet-search"
              type="search"
              inputMode="search"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
              style={{ fontSize: 16 }}
            />
          </div>
        )}
        <div className="ej-sheet-scroll">
          {content}
        </div>
      </div>
    </div>,
    portalHost,
  );
}

const PHONE_PORTRAIT_MQ = "(max-width: 767.98px) and (orientation: portrait)";
const PHONE_LANDSCAPE_MQ = "(max-height: 500px) and (max-width: 960px) and (orientation: landscape)";
const COMPACT_DOCK_MQ =
  "(max-width: 767.98px), (pointer: coarse) and (max-width: 820px), (max-height: 500px) and (max-width: 960px)";
const MOBILE_UI_MQ =
  "(pointer: coarse), (max-width: 820px), (max-height: 500px) and (max-width: 960px)";

/** Returns true if the current environment is a touch/mobile context (portrait or landscape phone). */
export function isMobileContext(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(MOBILE_UI_MQ).matches;
}

/** Reactive hook matching `isMobileContext()` across resizes, orientation flips, and pointer capabilities. */
export function useMobileUI(): boolean {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_UI_MQ);
    setMobile(mq.matches);
    const onChange = () => setMobile(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return mobile;
}

/** Matches the compact mobile dock media query in ej-responsive.css (including phone landscape <= 500px tall). */
export function useCompactDock(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(COMPACT_DOCK_MQ);
    setCompact(mq.matches);
    const onChange = () => setCompact(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return compact;
}

/**
 * Distinguishes phone portrait vs phone landscape while leaving desktop & full-height tablets untouched.
 * - Portrait phone: width <= 767.98px and portrait orientation
 * - Landscape phone: height <= 500px and width <= 960px (covers 800x360, 844x390, 932x430)
 */
export function usePhoneLayout(): {
  isPhone: boolean;
  isPhonePortrait: boolean;
  isPhoneLandscape: boolean;
} {
  const [state, setState] = useState({
    isPhone: false,
    isPhonePortrait: false,
    isPhoneLandscape: false,
  });

  useEffect(() => {
    const mqP = window.matchMedia(PHONE_PORTRAIT_MQ);
    const mqL = window.matchMedia(PHONE_LANDSCAPE_MQ);
    const update = () => {
      const isPhoneLandscape = mqL.matches;
      const isPhonePortrait = !isPhoneLandscape && (mqP.matches || window.innerWidth <= 767.98);
      setState({
        isPhone: isPhonePortrait || isPhoneLandscape,
        isPhonePortrait,
        isPhoneLandscape,
      });
    };
    update();
    mqP.addEventListener("change", update);
    mqL.addEventListener("change", update);
    window.addEventListener("resize", update);
    return () => {
      mqP.removeEventListener("change", update);
      mqL.removeEventListener("change", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return state;
}
