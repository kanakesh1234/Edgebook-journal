"use client";

import { useEffect, useRef } from "react";
import { useApp } from "@/lib/store";
import type { MacroCalendarEvent } from "@/lib/macro-news";

const REFRESH_INTERVAL_MS = 15 * 60 * 1000;

let _lastAttemptAt = 0;
let _inflight: Promise<void> | null = null;
let _activeSubscribers = 0;
let _listenersAttached = false;
let _pollInterval: number | null = null;

async function syncMacroCalendarOnce(force = false): Promise<void> {
  if (typeof window === "undefined") return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;

  const state = useApp.getState();
  if (state.status !== "authenticated" || !state.user) return;

  const now = Date.now();
  const lastSynced = Math.max(_lastAttemptAt, state.macroCalendar.lastSyncedAt ?? 0);
  if (!force && lastSynced > 0 && now - lastSynced < REFRESH_INTERVAL_MS) {
    return;
  }

  if (_inflight) return _inflight;
  _lastAttemptAt = now;

  _inflight = (async () => {
    try {
      const res = await fetch("/api/minato/news?scope=week&includeMedium=1", {
        cache: "no-store",
      });
      if (!res.ok) {
        await useApp.getState().upsertMacroCalendarEvents([], {
          status: "error",
          error: `Macro feed returned ${res.status}`,
        });
        return;
      }
      const data = (await res.json()) as {
        live?: boolean;
        events?: MacroCalendarEvent[];
      };
      if (data.live && Array.isArray(data.events) && data.events.length > 0) {
        await useApp.getState().upsertMacroCalendarEvents(data.events, {
          status: "live",
          error: null,
        });
      } else {
        await useApp.getState().upsertMacroCalendarEvents([], {
          status: "error",
          error: "Live macro feed unavailable",
        });
      }
    } catch (err) {
      await useApp.getState().upsertMacroCalendarEvents([], {
        status: "error",
        error: err instanceof Error ? err.message : "Network error",
      });
    }
  })().finally(() => {
    _inflight = null;
  });

  return _inflight;
}

function handleOnline() {
  void syncMacroCalendarOnce(false);
}

function handleVisible() {
  if (document.visibilityState === "visible") {
    void syncMacroCalendarOnce(false);
  }
}

/**
 * Automatically keeps the user's macro economic calendar fresh in the background.
 * - Singleton listener & single-fetch guard across all mounted consumers.
 * - Deduplicates concurrent requests and throttles refreshes to every 15 minutes.
 * - Persists merged historical + upcoming events into JournalPayload (IndexedDB + Drive).
 */
export function useMacroCalendar() {
  const status = useApp((s) => s.status);
  const macroCalendar = useApp((s) => s.macroCalendar);
  const startedRef = useRef(false);

  useEffect(() => {
    if (status !== "authenticated") return;
    if (!startedRef.current) {
      startedRef.current = true;
      void syncMacroCalendarOnce(false);
    }

    _activeSubscribers += 1;
    if (!_listenersAttached) {
      _listenersAttached = true;
      _pollInterval = window.setInterval(() => {
        void syncMacroCalendarOnce(false);
      }, REFRESH_INTERVAL_MS);
      window.addEventListener("online", handleOnline);
      document.addEventListener("visibilitychange", handleVisible);
    }

    return () => {
      _activeSubscribers = Math.max(0, _activeSubscribers - 1);
      if (_activeSubscribers === 0 && _listenersAttached) {
        _listenersAttached = false;
        if (_pollInterval !== null) {
          window.clearInterval(_pollInterval);
          _pollInterval = null;
        }
        window.removeEventListener("online", handleOnline);
        document.removeEventListener("visibilitychange", handleVisible);
      }
    };
  }, [status]);

  return macroCalendar;
}
