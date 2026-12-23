"use client";

import { useEffect } from "react";
import { useRouter, usePathname } from "next/navigation";
import { motion } from "motion/react";
import { useApp } from "@/lib/store";
import { useBootstrap } from "@/lib/bootstrap";
import { prefetchImageUrls } from "@/lib/images";
import { dataStore } from "@/lib/services/storage";
import { LogoMark } from "@/components/landing/logo";
import { BottomTabs, MobileTopBar, Sidebar, TabletRail } from "@/components/shell/nav";
import { EntryFormModal } from "@/components/journal/entry-form-modal";
import { useMacroCalendar } from "@/components/journal/use-macro-calendar";
import { usePropRulesAutoRefresh } from "@/components/lab/use-prop-rules-refresh";
import { Minato } from "@/components/ai/minato";
import { AppErrorBoundary } from "@/components/ui/error-boundary";

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.4 }}
        className="relative flex flex-col items-center gap-5"
      >
        <div className="relative">
          <motion.span
            className="absolute inset-0 rounded-2xl border border-gold/30"
            animate={{ scale: [1, 1.45], opacity: [0.7, 0] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeOut" }}
            aria-hidden
          />
          <LogoMark className="h-14 w-14" />
        </div>
        <p className="text-[11px] font-medium uppercase tracking-[0.28em] text-faint">Opening your journal</p>
      </motion.div>
    </div>
  );
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  useBootstrap();
  const status = useApp((s) => s.status);
  const entries = useApp((s) => s.entries);
  useMacroCalendar();
  usePropRulesAutoRefresh();
  const router = useRouter();
  const pathname = usePathname();

  // Background-warm recent trade chart thumbnails into IndexedDB + memory so Journal and trade modals paint instantly.
  useEffect(() => {
    if (status !== "authenticated" || entries.length === 0) return;
    const recentIds: string[] = [];
    for (let i = 0; i < entries.length && recentIds.length < 24; i++) {
      const firstImg = entries[i]?.images?.[0]?.id;
      if (firstImg) recentIds.push(firstImg);
    }
    if (recentIds.length === 0) return;
    const timer = window.setTimeout(() => {
      void prefetchImageUrls(recentIds, (id) => dataStore.getImage(id), 4);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [status, entries]);

  // Fullscreen mode for the backtesting workspace and the lesson writer
  const isBacktestingWorkspace = pathname.startsWith("/backtesting/session") || pathname === "/lessons/new";

  useEffect(() => {
    if (status === "guest") {
      const target = pathname && pathname !== "/" && pathname !== "/dashboard"
        ? `/login?next=${encodeURIComponent(pathname)}`
        : "/login";
      router.replace(target);
    }
  }, [status, router, pathname]);

  if (status !== "authenticated") return <Splash />;

  // Fullscreen backtesting workspace — no sidebar, no mobile bars, edge-to-edge
  if (isBacktestingWorkspace) {
    return (
      <div className="min-h-dvh bg-canvas">
        <main id="content" tabIndex={-1} className="relative min-h-dvh w-full outline-none">
          <AppErrorBoundary>{children}</AppErrorBoundary>
        </main>
      </div>
    );
  }

  const wide = pathname.startsWith("/dashboard");
  const isSettings = pathname.startsWith("/settings");

  return (
    <div className="min-h-dvh bg-canvas" data-wide={wide ? "true" : undefined}>
      {/* Keyboard shortcut: jump straight past navigation */}
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[200] focus:rounded-lg focus:bg-gold-strong focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-on-gold"
      >
        Skip to content
      </a>

      {/* One shell per device class — only one is visible at a time (see shell/nav.tsx). */}
      <Sidebar />
      <TabletRail />
      <MobileTopBar />

      <main id="content" tabIndex={-1} className="app-main relative min-h-dvh w-full outline-none">
        <div className={`mx-auto w-full max-w-[var(--content-max)] ${isSettings ? "xl:max-w-[87.5rem]" : ""}`}>
          <AppErrorBoundary>{children}</AppErrorBoundary>
        </div>
      </main>

      <BottomTabs />
      <EntryFormModal />
      <Minato />
    </div>
  );
}
