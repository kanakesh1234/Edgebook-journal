"use client";

/* ------------------------------------------------------------------ */
/*  Per-Session Auto-Mark Sidecar Store (Zustand)                     */
/*  Primary storage: Google Drive (/api/backtesting/auto-mark)        */
/*  Local cache: localStorage (`edgebook:auto-mark:<sessionId>`)      */
/*  Holds ONLY IDs + per-type switches + cleared flag.                */
/* ------------------------------------------------------------------ */

import { create } from "zustand";
import {
  clearAllVirtualAutoMarks,
  createEmptyAutoMarkSidecar,
  loadAutoMarkSidecar,
  recordAdoptedConcept,
  recordDeletedAdoptedDrawing,
  recordDeletedConcept,
  remarkAllAutoMarks,
  sanitizeAutoMarkSidecar,
  saveAutoMarkSidecar,
  setAutoMarkSwitch,
  type AutoMarkSidecar,
  type AutoMarkSwitchKey,
} from "./auto-mark";

let driveSyncTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleDriveSync(sidecar: AutoMarkSidecar) {
  if (typeof window === "undefined" || !sidecar.sessionId) return;
  if (driveSyncTimer) clearTimeout(driveSyncTimer);
  driveSyncTimer = setTimeout(() => {
    driveSyncTimer = null;
    void fetch("/api/backtesting/auto-mark", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sidecar }),
    }).catch(() => {
      /* offline or unauthenticated — localStorage still holds the state */
    });
  }, 450);
}

interface AutoMarkStoreState {
  sessionId: string;
  sidecar: AutoMarkSidecar;
  bindSession: (sessionId: string) => void;
  adoptConcept: (stableConceptId: string, drawingId: string) => void;
  deleteConcept: (stableConceptId: string) => void;
  deleteAdoptedDrawing: (drawingId: string) => void;
  setSwitch: (key: AutoMarkSwitchKey, enabled: boolean) => void;
  remarkAll: () => void;
  clearAutoMarks: () => void;
}

export const useAutoMarkStore = create<AutoMarkStoreState>((set, get) => ({
  sessionId: "",
  sidecar: createEmptyAutoMarkSidecar(""),

  bindSession: (sessionId) => {
    const cleanId = (sessionId || "").trim();
    if (cleanId === get().sessionId && cleanId !== "") return;
    const local = loadAutoMarkSidecar(cleanId);
    set({ sessionId: cleanId, sidecar: local });

    // Hydrate from Google Drive (primary store) if signed in; newest updatedAt wins
    if (typeof window !== "undefined" && cleanId) {
      void fetch(`/api/backtesting/auto-mark?sessionId=${encodeURIComponent(cleanId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { sidecar?: unknown } | null) => {
          if (!data?.sidecar) return;
          if (get().sessionId !== cleanId) return;
          const remote = sanitizeAutoMarkSidecar(cleanId, data.sidecar);
          const current = get().sidecar;
          if (remote.updatedAt > current.updatedAt) {
            saveAutoMarkSidecar(remote);
            set({ sidecar: remote });
          }
        })
        .catch(() => {
          /* ignore offline / unauthed */
        });
    }
  },

  adoptConcept: (stableConceptId, drawingId) => {
    const { sidecar } = get();
    const next = recordAdoptedConcept(sidecar, stableConceptId, drawingId);
    saveAutoMarkSidecar(next);
    scheduleDriveSync(next);
    set({ sidecar: next });
  },

  deleteConcept: (stableConceptId) => {
    const { sidecar } = get();
    const next = recordDeletedConcept(sidecar, stableConceptId);
    saveAutoMarkSidecar(next);
    scheduleDriveSync(next);
    set({ sidecar: next });
  },

  deleteAdoptedDrawing: (drawingId) => {
    const { sidecar } = get();
    const next = recordDeletedAdoptedDrawing(sidecar, drawingId);
    if (next === sidecar) return;
    saveAutoMarkSidecar(next);
    scheduleDriveSync(next);
    set({ sidecar: next });
  },

  setSwitch: (key, enabled) => {
    const { sidecar } = get();
    const next = setAutoMarkSwitch(sidecar, key, enabled);
    saveAutoMarkSidecar(next);
    scheduleDriveSync(next);
    set({ sidecar: next });
  },

  remarkAll: () => {
    const { sidecar } = get();
    const next = remarkAllAutoMarks(sidecar);
    saveAutoMarkSidecar(next);
    scheduleDriveSync(next);
    set({ sidecar: next });
  },

  clearAutoMarks: () => {
    const { sidecar } = get();
    const next = clearAllVirtualAutoMarks(sidecar);
    saveAutoMarkSidecar(next);
    scheduleDriveSync(next);
    set({ sidecar: next });
  },
}));
