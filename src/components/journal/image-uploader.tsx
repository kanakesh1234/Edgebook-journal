"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { EntryImage } from "@/lib/types";
import { MAX_IMAGES_PER_ENTRY } from "@/lib/types";
import { ImageError, processImageFile } from "@/lib/images";
import { useImageUrls } from "@/lib/hooks";
import { bytesToSize, formatNyParts } from "@/lib/format";
import { toast, useToasts } from "@/components/ui/toast";
import { ImageIcon, PlusIcon, XIcon } from "@/components/ui/icons";
import { Spinner } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";
import { CloseBadgeIcon, PhotoIcon } from "@/components/practice/icons";
import { cn, uid } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Paste targeting                                                    */
/*  Several uploaders can be mounted at once (chart + compare chart).  */
/*  The one the user last hovered, focused or clicked receives a       */
/*  paste; with no interaction yet, the first mounted one does.        */
/* ------------------------------------------------------------------ */

const registry: string[] = [];
let lastActive: string | null = null;
const subscribers = new Set<() => void>();
const emit = () => subscribers.forEach((fn) => fn());
const resolveActive = (): string | null =>
  lastActive && registry.includes(lastActive) ? lastActive : registry[0] ?? null;
const snapshot = () => `${resolveActive() ?? ""}|${registry.length}`;
const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
};

function isEditable(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type !== "file");
}

function imagesFromClipboard(data: DataTransfer | null): File[] {
  if (!data) return [];
  const out: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === "file" && item.type.startsWith("image/")) {
      const f = item.getAsFile();
      if (f) out.push(f);
    }
  }
  if (out.length === 0) {
    for (const f of Array.from(data.files ?? [])) if (f.type.startsWith("image/")) out.push(f);
  }
  return out;
}

/** Clipboard screenshots arrive as a generic "image.png" — give them a readable name. */
function nameClipboardFile(file: File, index: number): File {
  if (file.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(file.name)) return file;
  const { hh, mm } = formatNyParts(Date.now());
  const ext = (file.type.split("/")[1] || "png").replace("jpeg", "jpg");
  return new File([file], `Pasted screenshot ${hh}.${mm} NY${index ? `-${index + 1}` : ""}.${ext}`, { type: file.type });
}

interface PendingItem {
  id: string;
  preview: string;
}

export interface UploadItem {
  meta: EntryImage;
  /** Null when the binary is already persisted in the store. */
  blob: Blob | null;
}

const REORDER_MIME = "application/x-edgebook-chart-idx";

function ProgressRing() {
  const reduced = useReducedMotion();
  return (
    <svg viewBox="0 0 40 40" className="h-10 w-10 -rotate-90 drop-shadow-[0_2px_8px_rgba(0,0,0,0.45)]" aria-hidden>
      <circle cx="20" cy="20" r="16" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="3" />
      <motion.circle
        cx="20"
        cy="20"
        r="16"
        fill="none"
        stroke="#D8B36A"
        strokeWidth="3"
        strokeLinecap="round"
        strokeDasharray="100.53"
        initial={{ strokeDashoffset: 92 }}
        animate={reduced ? { strokeDashoffset: 24 } : { strokeDashoffset: [92, 18] }}
        transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
      />
    </svg>
  );
}

export function ImageUploader({
  items,
  onChange,
  max = MAX_IMAGES_PER_ENTRY,
  variant = "default",
}: {
  items: UploadItem[];
  onChange: (items: UploadItem[]) => void;
  max?: number;
  /** "apple": a quiet row of square attachments with a single add tile (used by the Practice question composer). */
  variant?: "default" | "apple";
}) {
  const reduced = useReducedMotion();
  const uploaderId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<PendingItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [isMac, setIsMac] = useState(false);
  const existingIds = items.filter((i) => !i.blob).map((i) => i.meta.id);
  const existingUrls = useImageUrls(existingIds);
  const [localUrls, setLocalUrls] = useState<Record<string, string>>({});

  const localUrlsRef = useRef<Record<string, string>>({});
  /** Raw-file preview URLs, reused as the thumbnail until the processed blob's URL exists (no flash). */
  const previewByIdRef = useRef<Record<string, string>>({});
  const itemsRef = useRef(items);
  const pendingRef = useRef(0);
  const onChangeRef = useRef(onChange);
  itemsRef.current = items;
  onChangeRef.current = onChange;

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform) || /Mac OS X/.test(navigator.userAgent));
  }, []);

  // Lightbox keyboard handling (Esc / Space closes, Left / Right cycles)
  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        setLightboxIdx(null);
      } else if (e.key === "ArrowRight" && itemsRef.current.length > 1) {
        e.preventDefault();
        setLightboxIdx((i) => (i === null ? null : (i + 1) % itemsRef.current.length));
      } else if (e.key === "ArrowLeft" && itemsRef.current.length > 1) {
        e.preventDefault();
        setLightboxIdx((i) => (i === null ? null : (i - 1 + itemsRef.current.length) % itemsRef.current.length));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightboxIdx]);

  // Which uploader receives a paste.
  const snap = useSyncExternalStore(subscribe, snapshot, () => "|0");
  const [activeId, mountedCount] = snap.split("|");
  const isActive = activeId === uploaderId;
  const showTarget = isActive && Number(mountedCount) > 1;

  useEffect(() => {
    registry.push(uploaderId);
    emit();
    return () => {
      const i = registry.indexOf(uploaderId);
      if (i >= 0) registry.splice(i, 1);
      if (lastActive === uploaderId) lastActive = null;
      emit();
    };
  }, [uploaderId]);

  const claim = () => {
    if (lastActive === uploaderId) return;
    lastActive = uploaderId;
    emit();
  };

  // Object URL lifecycle: create for new blobs, revoke for removed ones.
  useEffect(() => {
    const prev = localUrlsRef.current;
    const next = { ...prev };
    const ids = new Set<string>();
    for (const item of items) {
      if (!item.blob) continue;
      ids.add(item.meta.id);
      if (!next[item.meta.id]) next[item.meta.id] = URL.createObjectURL(item.blob);
    }
    for (const id of Object.keys(next)) {
      if (!ids.has(id)) {
        URL.revokeObjectURL(next[id]);
        delete next[id];
      }
    }
    for (const id of Object.keys(previewByIdRef.current)) {
      if (!items.some((i) => i.meta.id === id)) {
        URL.revokeObjectURL(previewByIdRef.current[id]);
        delete previewByIdRef.current[id];
      }
    }
    localUrlsRef.current = next;
    setLocalUrls(next);
  }, [items]);

  // Revoke everything on unmount only.
  useEffect(
    () => () => {
      for (const url of Object.values(localUrlsRef.current)) URL.revokeObjectURL(url);
      for (const url of Object.values(previewByIdRef.current)) URL.revokeObjectURL(url);
    },
    [],
  );

  const urlFor = (item: UploadItem): string | undefined =>
    item.blob ? localUrls[item.meta.id] ?? previewByIdRef.current[item.meta.id] : existingUrls[item.meta.id] ?? undefined;

  const accept = async (fileList: FileList | File[]) => {
    const room = max - itemsRef.current.length - pendingRef.current;
    if (room <= 0) {
      toast.error(`Up to ${max} screenshot${max === 1 ? "" : "s"} here`);
      haptic.error();
      return;
    }
    const files = Array.from(fileList).slice(0, room);
    if (files.length === 0) return;
    if (fileList.length > room) toast.info(`Only ${room} more fit — added the first ${room}`);

    // Show every image immediately from the raw file, then swap in the processed copy.
    const batch = files.map((file) => ({ file, pending: { id: uid("pend"), preview: URL.createObjectURL(file) } }));
    pendingRef.current += batch.length;
    setPending((p) => [...p, ...batch.map((b) => b.pending)]);
    haptic.selection();

    const added: UploadItem[] = [];
    await Promise.all(
      batch.map(async ({ file, pending: pend }, i) => {
        try {
          const processed = await processImageFile(file);
          previewByIdRef.current[processed.meta.id] = pend.preview;
          added[i] = { meta: processed.meta, blob: processed.blob };
        } catch (err) {
          URL.revokeObjectURL(pend.preview);
          toast.error("Upload failed", err instanceof ImageError ? err.message : undefined);
        }
      }),
    );

    const ok = added.filter(Boolean);
    if (ok.length) {
      const next = [...itemsRef.current, ...ok].slice(0, max);
      itemsRef.current = next; // keep back-to-back pastes from clobbering each other
      onChangeRef.current(next);
      haptic.success();
    }
    pendingRef.current -= batch.length;
    setPending((p) => p.filter((x) => !batch.some((b) => b.pending.id === x.id)));
  };

  const acceptRef = useRef(accept);
  acceptRef.current = accept;

  // Clipboard paste → whichever uploader is the current target.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (resolveActive() !== uploaderId) return;
      const files = imagesFromClipboard(e.clipboardData);
      if (files.length === 0) return;
      if (isEditable(e.target) && e.clipboardData?.types.includes("text/plain")) return;
      e.preventDefault();
      void acceptRef.current(files.map(nameClipboardFile));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [uploaderId]);

  const [removingId, setRemovingId] = useState<string | null>(null);

  /** Apple-style delete: no confirmation dialog — the tile shrinks away and an Undo is offered instead. */
  const removeAt = (id: string) => {
    const index = itemsRef.current.findIndex((i) => i.meta.id === id);
    if (index < 0 || removingId) return;
    const removed = itemsRef.current[index];
    setRemovingId(id);
    if (lightboxIdx !== null) setLightboxIdx(null);
    haptic.selection();
    window.setTimeout(() => {
      const next = itemsRef.current.filter((i) => i.meta.id !== id);
      itemsRef.current = next;
      onChangeRef.current(next);
      setRemovingId(null);
      useToasts.getState().push("info", "Chart removed", undefined, {
        label: "Undo",
        onClick: () => {
          if (itemsRef.current.some((i) => i.meta.id === id) || itemsRef.current.length >= max) return;
          const restored = [...itemsRef.current];
          restored.splice(Math.min(index, restored.length), 0, removed);
          itemsRef.current = restored;
          onChangeRef.current(restored);
          haptic.success();
        },
      });
    }, 170);
  };

  const reorder = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= itemsRef.current.length || to >= itemsRef.current.length) return;
    const next = [...itemsRef.current];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    itemsRef.current = next;
    onChangeRef.current(next);
    haptic.selection();
  };

  const updateCaption = (id: string, caption: string) => {
    const next = itemsRef.current.map((item) =>
      item.meta.id === id ? { ...item, meta: { ...item.meta, caption: caption || undefined } } : item,
    );
    itemsRef.current = next;
    onChangeRef.current(next);
  };

  const used = items.length + pending.length;
  const apple = variant === "apple";
  const pasteKey = isMac ? "⌘V" : "Ctrl+V";
  const activeLightboxItem = lightboxIdx !== null ? items[lightboxIdx] ?? null : null;
  const activeLightboxUrl = activeLightboxItem ? urlFor(activeLightboxItem) : undefined;

  if (apple) {
    const slots = Array.from({ length: Math.min(max, used + (used < max ? 1 : 0)) }, (_, i) => i);
    return (
      <div
        onPointerEnter={claim}
        onFocusCapture={claim}
        onPointerDown={claim}
        data-paste-target={isActive ? "true" : undefined}
        className={cn(
          "-m-2 rounded-2xl p-2 transition-shadow duration-300",
          showTarget && "shadow-[0_0_0_1px_color-mix(in_srgb,var(--gold-strong)_35%,transparent)]",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple={max > 1}
          hidden
          onChange={(e) => {
            if (e.target.files) void accept(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
          {slots.map((idx) => {
            const item = items[idx] ?? null;
            const pend = !item ? pending[idx - items.length] : undefined;
            const url = item ? urlFor(item) : undefined;

            if (pend) {
              return (
                <motion.div
                  key={pend.id}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className="relative aspect-square overflow-hidden rounded-[14px] border border-gold/40 bg-canvas"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={pend.preview} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover opacity-80" draggable={false} />
                  <div className="absolute inset-0 grid place-items-center bg-black/25 backdrop-blur-[1px]">
                    <Spinner className="h-5 w-5 text-white" />
                  </div>
                </motion.div>
              );
            }

            if (!item) {
              const blocked = used >= max;
              return (
                <button
                  key={`empty-${idx}`}
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    claim();
                    void accept(e.dataTransfer.files);
                  }}
                  className={cn(
                    "group relative flex aspect-square flex-col items-center justify-center gap-1.5 rounded-[14px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50",
                    dragging ? "bg-gold/15" : "bg-ink/[0.05] hover:bg-ink/[0.08]",
                    blocked && "opacity-60",
                  )}
                >
                  <PhotoIcon className="h-6 w-6 text-gold-deep dark:text-gold" />
                  <span className="text-[12.5px] font-medium text-muted">Add photo</span>
                </button>
              );
            }

            const leaving = removingId === item.meta.id;
            return (
              <motion.div
                key={item.meta.id}
                role="group"
                tabIndex={0}
                aria-label={`Screenshot ${idx + 1} of ${max}. Press Delete to remove.`}
                onKeyDown={(e) => {
                  if (e.key === "Backspace" || e.key === "Delete") {
                    e.preventDefault();
                    removeAt(item.meta.id);
                  }
                }}
                initial={previewByIdRef.current[item.meta.id] ? false : { opacity: 0, scale: 0.94 }}
                animate={leaving ? { opacity: 0, scale: 0.88 } : { opacity: 1, scale: 1 }}
                transition={{ duration: leaving ? 0.17 : 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="group relative aspect-square overflow-hidden rounded-[14px] bg-canvas shadow-[0_0_0_1px_color-mix(in_srgb,var(--ink)_8%,transparent)] outline-none focus-visible:ring-2 focus-visible:ring-gold/50"
              >
                {url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={url} alt={item.meta.name} loading="lazy" decoding="async" className="h-full w-full object-cover" draggable={false} />
                ) : (
                  <div className="grid h-full place-items-center">
                    <Spinner className="h-4 w-4 text-faint" />
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => removeAt(item.meta.id)}
                  aria-label={`Remove photo ${idx + 1}`}
                  className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full text-black/55 drop-shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-transform duration-150 hover:scale-110 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
                >
                  <CloseBadgeIcon className="h-6 w-6" />
                </button>
              </motion.div>
            );
          })}
        </div>
      </div>
    );
  }

  /* ---- Liquid Glass Chart Uploader (default variant) ---- */
  return (
    <div
      onPointerEnter={claim}
      onFocusCapture={claim}
      onPointerDown={claim}
      data-paste-target={isActive ? "true" : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(REORDER_MIME)) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.types.includes(REORDER_MIME)) return;
        e.preventDefault();
        setDragging(false);
        claim();
        if (e.dataTransfer.files?.length) void accept(e.dataTransfer.files);
      }}
      className={cn(
        "rounded-[26px] transition-shadow duration-300",
        showTarget && "shadow-[0_0_0_1px_color-mix(in_srgb,var(--gold-strong)_35%,transparent)]",
      )}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple={max > 1}
        hidden
        onChange={(e) => {
          if (e.target.files) void accept(e.target.files);
          e.target.value = "";
        }}
      />

      {used === 0 ? (
        <motion.button
          type="button"
          whileTap={reduced ? undefined : { scale: 0.99 }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "group relative flex min-h-[220px] w-full flex-col items-center justify-center gap-3.5 rounded-[26px] border border-dashed backdrop-blur-xl transition-all duration-250 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/65",
            dragging
              ? "border-gold/70 bg-gold/[0.09] shadow-[0_18px_40px_-20px_color-mix(in_srgb,var(--gold)_35%,transparent),inset_0_1px_0_var(--edge-top)]"
              : "border-line-strong/85 bg-surface/85 shadow-[inset_0_1px_0_var(--edge-top)] hover:border-gold/45 hover:bg-well dark:border-white/[0.12] dark:bg-white/[0.03] dark:hover:border-gold/35 dark:hover:bg-white/[0.05]",
          )}
        >
          <span
            className={cn(
              "grid h-14 w-14 place-items-center rounded-[18px] border transition-transform duration-250 group-hover:scale-105",
              dragging
                ? "border-gold/50 bg-gold/[0.2] text-gold-deep dark:text-gold"
                : "border-gold/35 bg-gold/[0.13] text-gold-deep shadow-[inset_0_1px_0_var(--edge-top)] dark:text-gold",
            )}
          >
            <ImageIcon className="h-6 w-6" />
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
              {dragging ? "Drop to attach" : "Add chart"}
            </span>
            <kbd className="rounded-md border border-line bg-raised px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">
              {pasteKey}
            </kbd>
          </div>
        </motion.button>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <AnimatePresence mode="popLayout">
            {items.map((item, idx) => {
              const url = urlFor(item);
              const leaving = removingId === item.meta.id;
              const isOver = overIdx === idx && dragIdx !== null && dragIdx !== idx;
              return (
                <motion.div
                  key={item.meta.id}
                  layout={!reduced}
                  draggable={items.length > 1}
                  onDragStart={(e) => {
                    setDragIdx(idx);
                    const dt = (e as unknown as React.DragEvent).dataTransfer;
                    dt?.setData(REORDER_MIME, String(idx));
                    if (dt) dt.effectAllowed = "move";
                  }}
                  onDragOver={(e) => {
                    if (dragIdx === null) return;
                    e.preventDefault();
                    setOverIdx(idx);
                  }}
                  onDragLeave={() => {
                    if (overIdx === idx) setOverIdx(null);
                  }}
                  onDrop={(e) => {
                    if (dragIdx === null) return;
                    e.preventDefault();
                    e.stopPropagation();
                    reorder(dragIdx, idx);
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  onDragEnd={() => {
                    setDragIdx(null);
                    setOverIdx(null);
                  }}
                  role="group"
                  tabIndex={0}
                  aria-label={`Chart ${idx + 1} of ${max}. Space to zoom, Delete to remove.`}
                  onKeyDown={(e) => {
                    if (e.key === " ") {
                      e.preventDefault();
                      setLightboxIdx(idx);
                    } else if (e.key === "Backspace" || e.key === "Delete") {
                      e.preventDefault();
                      removeAt(item.meta.id);
                    }
                  }}
                  initial={previewByIdRef.current[item.meta.id] ? false : { opacity: 0, scale: 0.92 }}
                  animate={leaving ? { opacity: 0, scale: 0.88 } : { opacity: dragIdx === idx ? 0.55 : 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.88 }}
                  transition={{ type: "spring", stiffness: 320, damping: 26 }}
                  className={cn(
                    "group relative flex flex-col overflow-hidden rounded-[22px] border bg-surface shadow-[0_14px_30px_-18px_rgba(38,34,26,0.22),inset_0_1px_0_var(--edge-top)] outline-none transition-[border-color,box-shadow] focus-visible:ring-2 focus-visible:ring-gold/70 dark:bg-raised dark:shadow-[0_14px_30px_-18px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.08)]",
                    isOver ? "border-gold/70 ring-2 ring-gold/35" : "border-line dark:border-white/[0.09]",
                    items.length > 1 && "cursor-grab active:cursor-grabbing",
                  )}
                >
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-canvas/80 dark:bg-black/40">
                    {url ? (
                      <button
                        type="button"
                        onClick={() => setLightboxIdx(idx)}
                        aria-label={`Inspect chart ${idx + 1}`}
                        className="block h-full w-full focus-visible:outline-none"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={url} alt={item.meta.caption || item.meta.name} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" draggable={false} />
                      </button>
                    ) : (
                      <div className="grid h-full place-items-center">
                        <ProgressRing />
                      </div>
                    )}

                    {/* Top overlay controls */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-2.5">
                      <span className="rounded-full border border-white/[0.14] bg-black/55 px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-white/90 backdrop-blur-md">
                        {idx + 1}/{max}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeAt(item.meta.id);
                        }}
                        aria-label={`Remove chart ${idx + 1}`}
                        className="pointer-events-auto grid h-8 w-8 place-items-center rounded-full border border-white/[0.16] bg-black/55 text-white/90 shadow-[0_4px_12px_rgba(0,0,0,0.4)] backdrop-blur-xl transition-all hover:bg-loss/85 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                      >
                        <XIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Inline chart caption */}
                  <div
                    className="border-t border-line-soft bg-well/60 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.02]"
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <input
                      type="text"
                      value={item.meta.caption ?? ""}
                      onChange={(e) => updateCaption(item.meta.id, e.target.value)}
                      placeholder="Caption…"
                      maxLength={120}
                      aria-label={`Caption for chart ${idx + 1}`}
                      className="w-full bg-transparent text-[12.5px] text-ink outline-none placeholder:text-faint/65"
                    />
                  </div>
                </motion.div>
              );
            })}

            {pending.map((pend) => (
              <motion.div
                key={pend.id}
                layout={!reduced}
                initial={{ opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ type: "spring", stiffness: 320, damping: 26 }}
                className="relative aspect-[16/10] overflow-hidden rounded-[22px] border border-gold/45 bg-surface dark:bg-raised"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={pend.preview} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover opacity-65 blur-[1px]" draggable={false} />
                <div className="absolute inset-0 grid place-items-center bg-black/25">
                  <ProgressRing />
                </div>
              </motion.div>
            ))}

            {used < max && (
              <motion.button
                key="add-more-tile"
                layout={!reduced}
                type="button"
                whileTap={reduced ? undefined : { scale: 0.98 }}
                onClick={() => inputRef.current?.click()}
                className={cn(
                  "group flex aspect-[16/10] flex-col items-center justify-center gap-2 rounded-[22px] border border-dashed backdrop-blur-xl transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/65",
                  dragging
                    ? "border-gold/70 bg-gold/[0.09]"
                    : "border-line-strong/80 bg-surface/75 hover:border-gold/45 hover:bg-well dark:border-white/[0.12] dark:bg-white/[0.025] dark:hover:border-gold/35 dark:hover:bg-white/[0.045]",
                )}
              >
                <span className="grid h-10 w-10 place-items-center rounded-[13px] border border-line bg-well text-muted transition-colors group-hover:border-gold/40 group-hover:bg-gold/[0.14] group-hover:text-gold-deep dark:group-hover:text-gold">
                  <PlusIcon className="h-4 w-4" />
                </span>
                <span className="text-[12.5px] font-medium text-muted group-hover:text-ink">Add chart</span>
              </motion.button>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Fullscreen Liquid Glass Lightbox */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {activeLightboxItem && activeLightboxUrl && (
              <motion.div
                key="chart-lightbox"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={() => setLightboxIdx(null)}
                role="dialog"
                aria-modal="true"
                aria-label="Chart preview"
                className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 p-4 backdrop-blur-2xl sm:p-8"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIdx(null)}
                  aria-label="Close preview"
                  className="fixed right-5 top-5 z-10 grid h-11 w-11 place-items-center rounded-full border border-white/[0.16] bg-white/[0.1] text-white backdrop-blur-xl transition-colors hover:bg-white/[0.18] active:scale-95"
                >
                  <XIcon className="h-5 w-5" />
                </button>
                <motion.div
                  initial={{ scale: 0.94, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.94, opacity: 0 }}
                  transition={{ type: "spring", stiffness: 320, damping: 28 }}
                  onClick={(e) => e.stopPropagation()}
                  className="relative max-h-[88vh] max-w-[92vw] overflow-hidden rounded-[22px] border border-white/[0.14] bg-black shadow-[0_32px_90px_rgba(0,0,0,0.85)]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeLightboxUrl}
                    alt={activeLightboxItem.meta.caption || activeLightboxItem.meta.name}
                    className="max-h-[82vh] max-w-[90vw] object-contain"
                  />
                  <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] bg-black/70 px-4 py-2.5 text-[12px] text-white/75 backdrop-blur-md">
                    <span className="truncate font-medium text-white/90">{activeLightboxItem.meta.caption || activeLightboxItem.meta.name}</span>
                    <span className="shrink-0 font-mono tabular-nums text-white/60">
                      {activeLightboxItem.meta.width}×{activeLightboxItem.meta.height} · {bytesToSize(activeLightboxItem.meta.size)}
                    </span>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
