"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { formatExpiryCountdown, type HostConnectionState } from "@/lib/backtesting/sync-protocol";

const SPRING = { type: "spring" as const, stiffness: 320, damping: 28, mass: 0.9 };

function statusMeta(state: HostConnectionState, peerCount: number): { label: string; color: string; pulse: boolean } {
  switch (state) {
    case "connected":
      return {
        label: peerCount > 1 ? `Connected (${peerCount})` : "Connected",
        color: "#30D158",
        pulse: true,
      };
    case "reconnecting":
      return { label: "Reconnecting…", color: "#FF9F0A", pulse: true };
    case "disconnected":
      return { label: "Disconnected", color: "#FF453A", pulse: false };
    default:
      return { label: "Waiting", color: "rgba(255,255,255,0.42)", pulse: false };
  }
}

interface QrSyncPopoverProps {
  open: boolean;
  x: number;
  y: number;
  title: string;
  lanUrl: string;
  qrSvg: string;
  expiresAt: number;
  hostStatus: HostConnectionState;
  peerCount: number;
  slowConnection?: boolean;
  regenerating?: boolean;
  allowRemoteOrders?: boolean;
  onToggleAllowRemoteOrders?: (allow: boolean) => void;
  autoPauseWhileConfirming?: boolean;
  onToggleAutoPauseWhileConfirming?: (enabled: boolean) => void;
  pausedForConfirm?: boolean;
  onClose: () => void;
  onRegenerate: () => void;
  onDisconnect: () => void;
}

export function QrSyncPopover({
  open,
  x,
  y,
  title,
  lanUrl,
  qrSvg,
  expiresAt,
  hostStatus,
  peerCount,
  slowConnection = false,
  regenerating = false,
  allowRemoteOrders = false,
  onToggleAllowRemoteOrders,
  autoPauseWhileConfirming = true,
  onToggleAutoPauseWhileConfirming,
  pausedForConfirm = false,
  onClose,
  onRegenerate,
  onDisconnect,
}: QrSyncPopoverProps) {
  const reduced = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open, expiresAt]);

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
    const w = 268;
    const h = 430;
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

  const meta = statusMeta(hostStatus, peerCount);
  const countdown = formatExpiryCountdown(expiresAt, now);
  const isExpired = countdown === "Expired";

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          ref={ref}
          role="dialog"
          aria-label={`Device sync QR for ${title}`}
          data-host-sync-status={hostStatus}
          data-host-peer-count={peerCount}
          data-slow-connection={slowConnection ? "true" : "false"}
          data-paused-for-confirm={pausedForConfirm ? "true" : "false"}
          initial={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.9, y: -6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: -4 }}
          transition={reduced ? { duration: 0.14 } : SPRING}
          style={{
            position: "fixed",
            left: pos.left,
            top: pos.top,
            width: 268,
            zIndex: 9999,
            transformOrigin: "top left",
            fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', sans-serif",
          }}
          className="rounded-[22px] border border-white/[0.12] bg-[#141418]/92 p-3.5 text-white shadow-[0_24px_60px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl"
        >
          {/* Header: paired instruments + live status dot + close */}
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
                {meta.pulse && !reduced && (
                  <span
                    className="absolute inline-flex h-full w-full animate-ping rounded-full opacity-70"
                    style={{ backgroundColor: meta.color }}
                  />
                )}
                <span
                  className="relative inline-flex h-2 w-2 rounded-full transition-colors duration-200"
                  style={{ backgroundColor: meta.color }}
                />
              </span>
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-white/95">
                {title}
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
          <div className="relative mx-auto flex aspect-square w-[224px] items-center justify-center overflow-hidden rounded-[16px] bg-white p-2.5 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)]">
            <div
              className={`h-full w-full transition-opacity ${regenerating || isExpired ? "opacity-30" : "opacity-100"}`}
              dangerouslySetInnerHTML={{ __html: qrSvg }}
            />
            {isExpired && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/65 px-4 text-center backdrop-blur-sm">
                <span className="text-[12px] font-semibold text-white">QR expired</span>
                <button
                  type="button"
                  onClick={onRegenerate}
                  className="rounded-full bg-[#EAB308] px-3 py-1 text-[11px] font-semibold text-[#0B0B0F] transition hover:bg-[#FACC15]"
                >
                  Regenerate QR
                </button>
              </div>
            )}
          </div>

          {/* Status & Expiry row */}
          <div className="mt-3 flex items-center justify-between gap-2 text-[12px]">
            <span className="font-medium whitespace-nowrap" style={{ color: meta.color }}>
              {meta.label}
            </span>
            <span className="shrink-0 tabular-nums text-white/55">
              {isExpired ? "Expired" : `Expires ${countdown}`}
            </span>
          </div>
          {pausedForConfirm && (
            <div
              data-testid="host-popover-paused-for-confirm"
              className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#FF9F0A]/35 bg-[#FF9F0A]/14 px-2.5 py-1 text-[11px] font-semibold text-[#FFD60A]"
            >
              <span>Replay paused while confirming</span>
            </div>
          )}
          {slowConnection && (
            <div className="mt-1.5 flex items-center justify-between gap-2 rounded-lg border border-[#FF9F0A]/30 bg-[#FF9F0A]/12 px-2.5 py-1 text-[11px] text-[#FFD60A]">
              <span data-testid="host-slow-connection" className="font-semibold">
                Slow connection
              </span>
              <span className="text-[10px] text-[#FFD60A]/80">Drive fallback active</span>
            </div>
          )}

          {/* Host-side switch: Allow orders from remote (default OFF for new pairings) */}
          {onToggleAllowRemoteOrders && (
            <button
              type="button"
              role="switch"
              aria-checked={allowRemoteOrders}
              data-testid="host-allow-remote-orders-toggle"
              onClick={() => onToggleAllowRemoteOrders(!allowRemoteOrders)}
              className={`mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition active:scale-[0.98] ${
                allowRemoteOrders
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
                  : "border-white/[0.10] bg-white/[0.04] text-white/80 hover:bg-white/[0.08]"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold leading-tight">
                  Allow orders from remote
                </div>
                <div className="mt-0.5 text-[10px] text-white/55">
                  {allowRemoteOrders ? "Remote can submit validated orders" : "Off by default for new pairings"}
                </div>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  allowRemoteOrders ? "bg-emerald-500" : "bg-white/20"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    allowRemoteOrders ? "translate-x-[18px]" : "translate-x-[3px]"
                  }`}
                />
              </span>
            </button>
          )}

          {/* Host-side switch: Auto-pause replay while remote confirm sheet is open (default ON) */}
          {onToggleAutoPauseWhileConfirming && (
            <button
              type="button"
              role="switch"
              aria-checked={autoPauseWhileConfirming}
              data-testid="host-auto-pause-confirm-toggle"
              onClick={() => onToggleAutoPauseWhileConfirming(!autoPauseWhileConfirming)}
              className={`mt-1.5 flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition active:scale-[0.98] ${
                autoPauseWhileConfirming
                  ? "border-amber-400/35 bg-amber-500/12 text-amber-100"
                  : "border-white/[0.10] bg-white/[0.04] text-white/75 hover:bg-white/[0.08]"
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold leading-tight">
                  Auto-pause while confirming
                </div>
                <div className="mt-0.5 text-[10px] text-white/55">
                  {autoPauseWhileConfirming ? "Pauses replay while order sheet is open" : "Stale-candle guard still protects fills"}
                </div>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  autoPauseWhileConfirming ? "bg-amber-400" : "bg-white/20"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    autoPauseWhileConfirming ? "translate-x-[18px]" : "translate-x-[3px]"
                  }`}
                />
              </span>
            </button>
          )}

          {/* Action row: Regenerate QR, Copy link, Disconnect device */}
          <div className="mt-2.5 flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={onRegenerate}
              disabled={regenerating}
              aria-label="Regenerate QR"
              className="flex h-8 flex-1 items-center justify-center gap-1 rounded-full border border-white/[0.10] bg-white/[0.06] px-2.5 text-[11px] font-semibold text-white/85 transition hover:bg-white/[0.12] active:scale-[0.97] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
            >
              {regenerating ? "Refreshing…" : "Regenerate QR"}
            </button>

            <button
              type="button"
              onClick={onDisconnect}
              aria-label="Disconnect device"
              className="flex h-8 items-center justify-center rounded-full border border-[#FF453A]/30 bg-[#FF453A]/14 px-2.5 text-[11px] font-semibold text-[#FF6961] transition hover:bg-[#FF453A]/22 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF453A]"
            >
              Disconnect
            </button>

            <button
              type="button"
              onClick={copyLink}
              aria-label="Copy phone link"
              title="Copy sync link"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.10] bg-white/[0.07] text-white/85 transition hover:bg-white/[0.14] active:scale-[0.95] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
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
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

interface PhoneSyncPillProps {
  visible: boolean;
  title: string;
  hostStatus: HostConnectionState;
  peerCount: number;
  slowConnection?: boolean;
  allowRemoteOrders?: boolean;
  pausedForConfirm?: boolean;
  onShowQr: () => void;
  onDisconnect: () => void;
}

export function PhoneSyncPill({
  visible,
  title,
  hostStatus,
  peerCount,
  slowConnection = false,
  allowRemoteOrders = false,
  pausedForConfirm = false,
  onShowQr,
  onDisconnect,
}: PhoneSyncPillProps) {
  const reduced = useReducedMotion();
  const meta = statusMeta(hostStatus, peerCount);
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          data-host-sync-status={hostStatus}
          data-host-peer-count={peerCount}
          data-slow-connection={slowConnection ? "true" : "false"}
          data-allow-remote-orders={allowRemoteOrders ? "true" : "false"}
          data-paused-for-confirm={pausedForConfirm ? "true" : "false"}
          initial={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.94 }}
          transition={reduced ? { duration: 0.14 } : SPRING}
          className="fixed bottom-[76px] right-4 z-[9990] flex items-center gap-2 rounded-full border border-white/[0.12] bg-[#141418]/88 py-1.5 pl-3 pr-1.5 text-[12px] font-medium text-white shadow-[0_12px_32px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl"
          style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif" }}
        >
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: meta.color }}
          />
          <button
            type="button"
            onClick={onShowQr}
            className="flex items-center gap-1.5 text-white/90 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308] rounded"
          >
            <span>{title}</span>
            <span className="text-white/50">·</span>
            <span style={{ color: meta.color }}>{meta.label}</span>
            {pausedForConfirm && (
              <span
                data-testid="host-pill-paused-for-confirm"
                className="ml-0.5 rounded-full border border-amber-400/45 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200"
              >
                Replay paused while confirming
              </span>
            )}
            {allowRemoteOrders && (
              <span
                data-testid="host-pill-orders-on"
                className="ml-0.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300"
              >
                Orders ON
              </span>
            )}
            {slowConnection && (
              <span
                data-testid="host-slow-connection"
                className="ml-0.5 rounded-full border border-[#FF9F0A]/35 bg-[#FF9F0A]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#FFD60A]"
              >
                Slow connection
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={onDisconnect}
            aria-label="Disconnect device"
            title="Disconnect device"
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
