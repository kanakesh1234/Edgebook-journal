"use client";

import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { toast } from "@/components/ui/toast";
import { haptic } from "@/lib/haptics";
import { useApp } from "@/lib/store";
import {
  cleanName,
  deriveView,
  errorCopy,
  initialState,
  parseSnapshot,
  reducer,
  type FriendItem,
  type FriendsState,
  type Op,
  type RequestItem,
  type Snapshot,
} from "./friends-state";

/**
 * How often to re-check for requests other people sent you.
 */
export const POLL_MS = 20_000;
const REFOCUS_MIN_MS = 4_000;
const CHANNEL = "edgebook:friends";
const CACHE_KEY = "edgebook:friends:snapshot:v1";

/** Module-level SWR cache so navigating between tabs renders Friends in 0ms without skeleton lag. */
let memorySnapshot: Snapshot | null = null;
let memoryHandle: string | null = null;

function readCachedSnapshot(): Snapshot | null {
  if (memorySnapshot) return memorySnapshot;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { snapshot?: Snapshot; handle?: string | null };
    if (parsed.handle) memoryHandle = parsed.handle;
    if (parsed.snapshot && Array.isArray(parsed.snapshot.friends)) {
      memorySnapshot = parsed.snapshot;
      return parsed.snapshot;
    }
  } catch {
    /* ignore storage errors */
  }
  return null;
}

function writeCachedSnapshot(snapshot: Snapshot, handle?: string | null): void {
  memorySnapshot = snapshot;
  if (handle !== undefined) memoryHandle = handle;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ snapshot, handle: memoryHandle }),
    );
  } catch {
    /* quota or private mode */
  }
}

function buildInitialState(): FriendsState {
  const cached = readCachedSnapshot();
  if (!cached) return initialState;
  return {
    ...initialState,
    snapshot: cached,
    appliedAt: 1,
    load: "ready",
  };
}

export type MutationResult = { ok: true } | { ok: false; error: string };

async function post(body: Record<string, unknown>): Promise<MutationResult> {
  let res: Response;
  try {
    res = await fetch("/api/friends", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: "network" };
  }
  if (res.ok) return { ok: true };
  const d = (await res.json().catch(() => ({}))) as { error?: unknown };
  const code =
    typeof d.error === "string" ? d.error : res.status === 429 ? "rate_limited" : res.status === 401 ? "not_logged_in" : "unknown";
  return { ok: false, error: code };
}

export interface MyHandle {
  status: "loading" | "ready" | "error";
  handle: string | null;
}

/**
 * Everything the Friends screen needs, as one reactive source of truth.
 *
 *  - Hydrates immediately from memory / sessionStorage so opening `/friends` is instantaneous.
 *  - Mutations update the screen on the same frame (optimistic), then reconcile.
 *  - Background poll, tab focus, reconnect, and other open tabs all feed the same state.
 */
export function useFriends() {
  const settingsHandle = useApp((s) => s.settings.handle);
  const [state, dispatch] = useReducer(reducer, undefined, buildInitialState);
  const [me, setMe] = useState<MyHandle>(() => {
    const initial = settingsHandle || memoryHandle;
    return initial ? { status: "ready", handle: initial } : { status: "loading", handle: null };
  });
  const [shareEnabled, setShareEnabled] = useState(true);
  const [togglingShare, setTogglingShare] = useState(false);

  const clock = useRef(1);
  const opSeq = useRef(0);
  const inflight = useRef(false);
  const queued = useRef(false);
  const alive = useRef(true);
  const lastFetchEnd = useRef(0);
  const seenIncoming = useRef<Set<string> | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const announceArrivals = useCallback((data: Snapshot) => {
    const prev = seenIncoming.current;
    seenIncoming.current = new Set(data.incoming.map((r) => r.id));
    if (!prev) return;
    const fresh = data.incoming.filter((r) => !prev.has(r.id));
    if (fresh.length === 0) return;
    haptic.selection();
    if (fresh.length === 1) {
      toast.info("New friend request", `${cleanName(fresh[0].displayName, fresh[0].handle)} wants to compete.`);
    } else {
      toast.info(`${fresh.length} new friend requests`, "Review them under Requests.");
    }
  }, []);

  const fetchSnapshot = useCallback(async (): Promise<void> => {
    if (inflight.current) {
      queued.current = true;
      return;
    }
    inflight.current = true;
    const startedAt = ++clock.current;
    try {
      const res = await fetch("/api/friends", { cache: "no-store" });
      if (!alive.current) return;
      if (res.status === 401) {
        dispatch({ type: "load/fail", reason: "signed_out" });
      } else if (!res.ok) {
        dispatch({ type: "load/fail", reason: "server" });
      } else {
        const raw = (await res.json()) as { myHandle?: unknown; myShareEnabled?: unknown } & Record<string, unknown>;
        if (!alive.current) return;
        const data = parseSnapshot(raw);
        const serverHandle = typeof raw.myHandle === "string" && raw.myHandle ? raw.myHandle : undefined;
        if (typeof raw.myShareEnabled === "boolean") {
          setShareEnabled(raw.myShareEnabled);
        }
        if (serverHandle) {
          setMe({ status: "ready", handle: serverHandle });
        }
        writeCachedSnapshot(data, serverHandle);
        dispatch({ type: "snapshot", data, startedAt });
        announceArrivals(data);
      }
    } catch {
      if (alive.current) dispatch({ type: "load/fail", reason: "network" });
    } finally {
      inflight.current = false;
      lastFetchEnd.current = Date.now();
      if (queued.current && alive.current) {
        queued.current = false;
        void fetchSnapshot();
      }
    }
  }, [announceArrivals]);

  /* ---------- Live updates: initial load, poll, focus, reconnect, other tabs ---------- */
  useEffect(() => {
    alive.current = true;
    void fetchSnapshot();

    const visible = () => document.visibilityState === "visible";
    const poll = window.setInterval(() => {
      if (visible()) void fetchSnapshot();
    }, POLL_MS);
    const wake = () => {
      if (visible() && Date.now() - lastFetchEnd.current > REFOCUS_MIN_MS) void fetchSnapshot();
    };
    const reconnect = () => void fetchSnapshot();

    window.addEventListener("focus", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", reconnect);

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(CHANNEL);
      bc.onmessage = () => void fetchSnapshot();
      channel.current = bc;
    } catch {
      /* BroadcastChannel unsupported — polling still covers it */
    }

    return () => {
      alive.current = false;
      window.clearInterval(poll);
      window.removeEventListener("focus", wake);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", reconnect);
      bc?.close();
      channel.current = null;
    };
  }, [fetchSnapshot]);

  /* ---------- Fallback handle lookup only if /api/friends didn't already populate it ---------- */
  useEffect(() => {
    if (me.status === "ready" && me.handle) return;
    let cancelled = false;
    fetch("/api/profile/handle", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("handle"))))
      .then((d: { handle?: unknown }) => {
        if (!cancelled) {
          const h = typeof d.handle === "string" && d.handle ? d.handle : null;
          if (h) memoryHandle = h;
          setMe({ status: "ready", handle: h });
        }
      })
      .catch(() => {
        if (!cancelled && me.status !== "ready") setMe({ status: "error", handle: null });
      });
    return () => {
      cancelled = true;
    };
  }, [me.status, me.handle]);

  /* ---------- Mutations ---------- */

  const runOp = useCallback(
    async (op: Op, body: Record<string, unknown>): Promise<MutationResult> => {
      dispatch({ type: "op/start", op });
      const result = await post(body);
      if (result.ok) {
        dispatch({ type: "op/settle", key: op.key, at: ++clock.current });
        try {
          channel.current?.postMessage("changed");
        } catch {
          /* channel closed */
        }
        void fetchSnapshot();
      } else {
        dispatch({ type: "op/fail", key: op.key });
        const copy = errorCopy(result.error);
        toast.error(copy.title, copy.detail);
        haptic.error();
        if (result.error === "already_pending_or_friends" || result.error === "not_permitted") void fetchSnapshot();
      }
      return result;
    },
    [fetchSnapshot],
  );

  const nextKey = () => `op${++opSeq.current}`;

  const send = useCallback(
    async (person: { handle: string; displayName: string }) => {
      const key = nextKey();
      const result = await runOp(
        { key, kind: "send", handle: person.handle, displayName: person.displayName, tmpId: `tmp-${key}` },
        { action: "request", handle: person.handle },
      );
      if (result.ok) {
        haptic.success();
        toast.success("Request sent", `Waiting for ${person.displayName} to accept.`);
      }
      return result;
    },
    [runOp],
  );

  const accept = useCallback(
    async (item: RequestItem) => {
      const result = await runOp(
        { key: nextKey(), kind: "accept", id: item.id, handle: item.handle, displayName: item.displayName },
        { action: "respond", recordId: item.id, status: "accepted" },
      );
      if (result.ok) {
        haptic.success();
        toast.success("Friend added", `You and ${item.displayName} can now compare.`);
      }
      return result;
    },
    [runOp],
  );

  const decline = useCallback(
    (item: RequestItem) =>
      runOp({ key: nextKey(), kind: "decline", id: item.id }, { action: "respond", recordId: item.id, status: "declined" }),
    [runOp],
  );

  const cancel = useCallback(
    async (item: RequestItem): Promise<MutationResult> => {
      if (item.syncing) return { ok: false, error: "unknown" };
      return runOp({ key: nextKey(), kind: "cancel", id: item.id }, { action: "remove", recordId: item.id });
    },
    [runOp],
  );

  const remove = useCallback(
    async (friend: FriendItem) => {
      if (friend.syncing) return { ok: false, error: "unknown" } as const;
      const result = await runOp({ key: nextKey(), kind: "remove", id: friend.id }, { action: "remove", recordId: friend.id });
      if (result.ok) toast.info("Friend removed", `${friend.displayName} no longer sees your stats.`);
      return result;
    },
    [runOp],
  );

  const retry = useCallback(() => {
    dispatch({ type: "load/retry" });
    void fetchSnapshot();
  }, [fetchSnapshot]);

  const toggleSharing = useCallback(async (enabled: boolean) => {
    const prev = shareEnabled;
    setShareEnabled(enabled);
    setTogglingShare(true);
    const res = await post({ action: "set_sharing", enabled });
    setTogglingShare(false);
    if (!res.ok) {
      setShareEnabled(prev);
      toast.error("Couldn't update Drive sharing");
      haptic.error();
      return;
    }
    haptic.selection();
    toast.success(
      enabled ? "Drive sharing enabled" : "Drive sharing paused",
      enabled ? "Connected friends can view your synced trades & comment." : "Only competition totals are visible to friends.",
    );
  }, [shareEnabled]);

  const view = useMemo(() => deriveView(state), [state]);

  return {
    view,
    load: state.load,
    loadError: state.loadError,
    refreshFailed: state.refreshFailed,
    me,
    shareEnabled,
    togglingShare,
    toggleSharing,
    send,
    accept,
    decline,
    cancel,
    remove,
    retry,
  };
}

export type FriendsApi = ReturnType<typeof useFriends>;
