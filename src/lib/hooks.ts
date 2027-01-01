"use client";

import { useEffect, useState } from "react";
import { peekImageUrl, resolveImageUrl } from "./images";
import { resolveVideoUrl } from "./videos";
import { dataStore } from "./services/storage";

function readCachedUrls(ids: string[]): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const id of ids) {
    const hit = peekImageUrl(id);
    if (hit) out[id] = hit;
  }
  return out;
}

/** Resolve object URLs for stored image ids (memoized module-level, frame-0 sync hit from cache). */
export function useImageUrls(ids: string[], retryNonce = 0): Record<string, string | null> {
  const key = ids.join("|");
  const [urls, setUrls] = useState<Record<string, string | null>>(() => readCachedUrls(ids));

  useEffect(() => {
    let alive = true;
    const list = key ? key.split("|") : [];
    if (list.length === 0) {
      setUrls({});
      return;
    }
    setUrls((prev) => {
      const next: Record<string, string | null> = {};
      for (const id of list) {
        const hit = peekImageUrl(id);
        if (hit) next[id] = hit;
        else if (typeof prev[id] === "string") next[id] = prev[id];
      }
      return next;
    });
    for (const id of list) {
      if (peekImageUrl(id)) continue;
      void resolveImageUrl(id, (i) => dataStore.getImage(i)).then((url) => {
        if (!alive) return;
        setUrls((prev) => (prev[id] === url ? prev : { ...prev, [id]: url }));
      });
    }
    return () => {
      alive = false;
    };
  }, [key, retryNonce]);

  return urls;
}

/** Resolve object URLs for stored screen-recording video ids (memoized module-level). */
export function useVideoUrls(ids: string[], retryNonce = 0): Record<string, string | null> {
  const key = ids.join("|");
  const [urls, setUrls] = useState<Record<string, string | null>>({});

  useEffect(() => {
    let alive = true;
    const list = key ? key.split("|") : [];
    if (list.length === 0) {
      setUrls({});
      return;
    }
    setUrls((prev) => {
      const next: Record<string, string | null> = {};
      for (const id of list) {
        if (typeof prev[id] === "string") next[id] = prev[id];
      }
      return next;
    });
    Promise.all(
      list.map(async (id) => [id, await resolveVideoUrl(id, (i) => dataStore.getVideo(i))] as const),
    ).then((pairs) => {
      if (!alive) return;
      setUrls(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
  }, [key, retryNonce]);

  return urls;
}

export function useMounted() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted;
}

/** Animated count-up used by stat cards. */
export function useCountUp(target: number, duration = 900, enabled = true): number {
  const [value, setValue] = useState(enabled ? 0 : target);

  useEffect(() => {
    if (!enabled) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const initial = value;
    const delta = target - initial;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 4);
      setValue(initial + delta * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return value;
}
