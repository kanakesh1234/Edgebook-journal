"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";

const SPRING = { type: "spring" as const, stiffness: 320, damping: 28, mass: 0.9 };

interface QrSyncPopoverProps {
  open: boolean;
  x: number;
  y: number;
  symbol: string;
  timeframe: string;
  lanUrl: string;
  qrSvg: string;
  connected: boolean;
  onClose: () => void;
  onDisconnect: () => void;
}

export function QrSyncPopover({
  open,
  x,
  y,
  symbol,
  timeframe,
  lanUrl,
  qrSvg,
  connected,
  onClose,
  onDisconnect,
}: QrSyncPopoverProps) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [open, onClose]);

  const pos = useMemo(() => {
    if (typeof window === "undefined") return { left: x, top: y };
    const w = 248;
    const h = 304;
    const pad = 12;
    const left = Math.max(pad, Math.min(x, window.innerWidth - w - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - h - pad));
    return { left, top };
  }, [x, y]);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(lanUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard restrictions
    }
  };

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="dialog"
          aria-label={`Phone sync QR for ${symbol} ${timeframe}`}
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -4 }}
          transition={reduced ? { duration: 0.14 } : SPRING}
          style={{
            position: "fixed",
            left: pos.left,
            top: pos.top,
            width: 248,
            zIndex: 9999,
            transformOrigin: "top left",
            fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', sans-serif",
          }}
          className="rounded-[22px] border border-white/[0.12] bg-[#141418]/88 p-3.5 text-white shadow-[0_24px_60px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
        >
          {/* Header: symbol · tf + live status dot + close */}
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
                {connected && !reduced && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#30D158]/70" />
                )}
                <span
                  className="relative inline-flex h-2 w-2 rounded-full transition-colors duration-200"
                  style={{ backgroundColor: connected ? "#30D158" : "rgba(255,255,255,0.34)" }}
                />
              </span>
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-white/95">
                {symbol} · {timeframe}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close QR"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-white/60 transition hover:bg-white/[0.12] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          {/* Crisp vector QR code on pure white glass inset */}
          <div
            className="mx-auto flex aspect-square w-[212px] items-center justify-center overflow-hidden rounded-[16px] bg-white p-2.5 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]"
            dangerouslySetInnerHTML={{ __html: qrSvg }}
          />

          {/* Compact footer: status + copy link + disconnect */}
          <div className="mt-3 flex items-center justify-between gap-2">
            <span
              className="text-[12px] font-medium"
              style={{ color: connected ? "#30D158" : "rgba(255,255,255,0.52)" }}
            >
              {connected ? "Connected" : "Waiting"}
            </span>
            <div className="flex items-center gap-1.5">
              {connected && (
                <button
                  type="button"
                  onClick={onDisconnect}
                  aria-label="Disconnect phone"
                  className="flex h-8 items-center rounded-full border border-[#FF453A]/30 bg-[#FF453A]/14 px-2.5 text-[11px] font-semibold text-[#FF6961] transition hover:bg-[#FF453A]/22 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF453A]"
                >
                  End
                </button>
              )}
              <button
                type="button"
                onClick={copyLink}
                aria-label="Copy phone link"
                title={lanUrl}
                className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.07] text-white/85 transition hover:bg-white/[0.14] active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
              >
                {copied ? (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path d="M3.5 8.5L6.5 11.5L12.5 4.5" stroke="#30D158" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : (
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.8" stroke="currentColor" strokeWidth="1.4" />
                    <path d="M10.5 5.5V4.2C10.5 3.26 9.74 2.5 8.8 2.5H4.2C3.26 2.5 2.5 3.26 2.5 4.2V8.8C2.5 9.74 3.26 10.5 4.2 10.5H5.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface PhoneSyncPillProps {
  visible: boolean;
  symbol: string;
  timeframe: string;
  connected: boolean;
  onShowQr: () => void;
  onDisconnect: () => void;
}

export function PhoneSyncPill({
  visible,
  symbol,
  timeframe,
  connected,
  onShowQr,
  onDisconnect,
}: PhoneSyncPillProps) {
  const reduced = useReducedMotion();
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.94 }}
          transition={reduced ? { duration: 0.14 } : SPRING}
          className="fixed bottom-[76px] right-4 z-[9990] flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#141418]/86 py-1.5 pl-3 pr-1.5 text-[12px] font-medium text-white shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl"
          style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" }}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: connected ? "#30D158" : "#FF9F0A" }}
          />
          <button
            type="button"
            onClick={onShowQr}
            className="text-white/90 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308] rounded"
          >
            {symbol} · {timeframe}
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            aria-label="Disconnect phone"
            className="flex h-6 w-6 items-center justify-center rounded-full bg-white/[0.08] text-white/65 transition hover:bg-[#FF453A]/25 hover:text-[#FF6961] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF453A]"
          >
            <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
