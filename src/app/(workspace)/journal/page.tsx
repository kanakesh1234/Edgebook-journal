"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useApp, persistFailedSince } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { resolveReplayStrategy, strategyColor } from "@/lib/strategies";
import { buildFirmFilterOptions, buildWindowFilterOptions, filterSessions, fmtDay, type BtFilter } from "@/components/lab/lab-model";
import { ReplaySessionPills } from "@/components/backtesting/replay-session-pills";
import { useUi } from "@/lib/ui-store";
import type { JournalEntry } from "@/lib/types";
import { tradesForSetup } from "@/lib/setup-stats";
import { scopeToPrimary } from "@/lib/challenges";
import { formatSignedMoney, todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { EmptyState } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm";
import { toast } from "@/components/ui/toast";
import { EntryDetailModal } from "@/components/journal/entry-detail-modal";
import { EntryFormModal } from "@/components/journal/entry-form-modal";
import { MoveToChallengeModal } from "@/components/journal/move-to-challenge";
import { SetupDetail } from "@/components/lab/setup-detail";
import { LessonPicker } from "@/components/journal/lesson-links";
import { useLessonIndex } from "@/components/lessons/use-lesson-index";
import { Sym } from "@/components/journal/symbols";
import Link from "next/link";
import { ContextMenu, EASE, IconButton, MenuDivider, MenuItem, SPRING } from "@/components/journal/journal-ui";
import { ReviewsPanel } from "@/components/review/reviews-panel";
import { classifyMistakes, hasMistake, MISTAKE_BY_KEY, mistakesOfEntry } from "@/lib/review/mistakes";
import { monthOf, mondayOf } from "@/lib/review/period";
import { JournalToolbar, type Crumb } from "@/components/journal/journal-toolbar";
import { SidebarContent } from "@/components/journal/journal-sidebar";
import { FolderList, Timeline, type Money, type RowProps } from "@/components/journal/journal-views";
import {
  buildTree, childrenOf, filterEntries, isReviewLens, needsReview, parentPath, pathLabel, pct, sortEntries, summarize, tradesForLesson,
  type Lens, type MistakeFilter, type Outcome, type SortKey, type ViewMode,
} from "@/components/journal/journal-model";
import { cn } from "@/lib/utils";
import { TerminalBridge } from "@/components/journal/terminal-bridge";

const VIEW_KEY = "edgebook.journal.view";

/**
 * Journal — a logbook you browse like Files or Photos.
 *   Browse  → sidebar (Library · Dates · Setups) and a List / Grid / Folders switcher
 *   Find    → Search, Go to date, filters, sort — all in one quiet toolbar
 *   Open    → single click, ← → to step through the visible order, right-click for actions
 *   Review  → the entry sheet; Learn → "Next time" and the setup folders
 * All data comes from the existing store; this file only owns view state.
 */
export default function JournalPage() {
  const router = useRouter();
  const allEntries = useApp((s) => s.entries);
  const rawSettings = useApp((s) => s.settings);
  const { entries, settings } = useMemo(() => scopeToPrimary(rawSettings, allEntries), [rawSettings, allEntries]);
  const playbook = useMemo(() => settings.playbook ?? [], [settings]);
  const replaySessions = useBacktest((s) => s.sessions);
  const loadSessionList = useBacktest((s) => s.loadSessionList);
  useEffect(() => {
    void loadSessionList();
  }, [loadSessionList]);
  const hideBalances = useUi((s) => s.hideBalances);
  const money: Money = useCallback(
    (n) => formatSignedMoney(n, settings.currency, { masked: hideBalances }),
    [settings.currency, hideBalances],
  );

  // ── view state ────────────────────────────────────────────────
  const [view, setViewState] = useState<ViewMode>("list");
  const [lens, setLens] = useState<Lens>({ kind: "all" });
  const [path, setPathState] = useState(""); // "" | YYYY | YYYY-MM | YYYY-MM-DD
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState<Outcome>("all");
  const [instrument, setInstrument] = useState("all");
  const [strategyFilter, setStrategyFilter] = useState("all");
  const [firmFilter, setFirmFilter] = useState("all");
  const [windowFilter, setWindowFilter] = useState("all");
  const [replayStatusFilter, setReplayStatusFilter] = useState<BtFilter>("all");
  const [mistake, setMistake] = useState<MistakeFilter>("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const dirRef = useRef(1);
  // Weekly / Monthly review periods, and where "back" returns to after drilling into trades from a review.
  const [reviewWeek, setReviewWeek] = useState(() => mondayOf(todayKey()));
  const [reviewMonth, setReviewMonth] = useState(() => monthOf(todayKey()));
  const [returnTo, setReturnTo] = useState<"weekly" | "monthly" | null>(null);

  useEffect(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY);
      if (v === "list" || v === "grid" || v === "folders") setViewState(v);
    } catch { /* ignore */ }
  }, []);
  // Deep links from Lessons or Minato Jarvis actions: /journal?trade=ID opens that trade
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const trade = q.get("trade"), lesson = q.get("lesson"), review = q.get("review"), mistake = q.get("mistake"), period = q.get("period");
    if (!trade && !lesson && !review && !mistake) return;
    if (review === "weekly") { setLens({ kind: "weekly" }); if (period && /^\d{4}-\d{2}-\d{2}$/.test(period)) setReviewWeek(mondayOf(period)); }
    if (review === "monthly") { setLens({ kind: "monthly" }); if (period && /^\d{4}-\d{2}$/.test(period)) setReviewMonth(period); }
    if (mistake) setLens({ kind: "mistake", key: mistake });
    if (lesson) setLens({ kind: "lesson", id: lesson });
    if (trade) setViewingId(trade);
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  useEffect(() => {
    const onOpenTrade = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tradeId?: string }>).detail;
      if (detail?.tradeId) setViewingId(detail.tradeId);
    };
    window.addEventListener("edgebook:open-trade", onOpenTrade);
    return () => window.removeEventListener("edgebook:open-trade", onOpenTrade);
  }, []);
  const setView = (v: ViewMode) => { haptic.selection(); setViewState(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  const setPath = useCallback((next: string) => {
    setPathState((cur) => { dirRef.current = next.length >= cur.length ? 1 : -1; return next; });
    setMobileNav(false);
  }, []);

  // ── overlays ──────────────────────────────────────────────────
  const [viewingId, setViewingId] = useState<string | null>(null);
  const [openSetupId, setOpenSetupId] = useState<string | null>(null);
  const [editing, setEditing] = useState<JournalEntry | null>(null);
  const [deleting, setDeleting] = useState<JournalEntry | null>(null);
  const [moving, setMoving] = useState<JournalEntry | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [menu, setMenu] = useState<{ entry: JournalEntry; x: number; y: number } | null>(null);
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(true);
  const [mobileNav, setMobileNav] = useState(false);
  // The navigator docks beside the content only when the page itself is wide enough (measured, not viewport-based);
  // otherwise it is a slide-over sheet, so desktop-in-a-narrow-column, tablet and phone all share one layout.
  const rootRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = rootRef.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= 1040));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── selection ─────────────────────────────────────────────────
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const anchorRef = useRef<string | null>(null);

  // ── derived data ──────────────────────────────────────────────
  const setupInfos = useMemo(() => playbook.map((s) => ({ setup: s, trades: tradesForSetup(s, entries) })), [playbook, entries]);
  const activeSetup = lens.kind === "setup" ? setupInfos.find((i) => i.setup.id === lens.id) ?? null : null;

  // Lessons: which of my lessons have trades linked to them (the Lessons list in the sidebar).
  const { byId: lessonById } = useLessonIndex();
  const lessonInfos = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of entries) for (const id of e.lessonIds ?? []) counts.set(id, (counts.get(id) ?? 0) + 1);
    return { counts, list: [...counts].flatMap(([id, count]) => { const l = lessonById.get(id); return l ? [{ id, title: l.title, count }] : []; }).sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)) };
  }, [entries, lessonById]);
  const mistakeGroups = useMemo(() => classifyMistakes(entries), [entries]);
  const activeMistake = lens.kind === "mistake" ? mistakeGroups.find((g) => g.key === lens.key) ?? null : null;
  const activeLessonId = lens.kind === "lesson" && (lessonInfos.counts.get(lens.id) ?? 0) > 0 ? lens.id : null;
  const effLens: Lens = (lens.kind === "setup" && !activeSetup) || (lens.kind === "lesson" && !activeLessonId) || (lens.kind === "mistake" && !activeMistake) ? { kind: "all" } : lens;
  const inReview = isReviewLens(effLens);

  const base = useMemo(() => {
    if (effLens.kind === "replays") return [];
    if (effLens.kind === "review") return entries.filter(needsReview);
    if (effLens.kind === "mistake") { const key = effLens.key; return entries.filter((e) => hasMistake(e, key)); }
    if (effLens.kind === "ids") { const ids = new Set(effLens.ids); return entries.filter((e) => ids.has(e.id)); }
    if (effLens.kind === "lesson" && activeLessonId) return tradesForLesson(activeLessonId, entries);
    if (effLens.kind === "setup" && activeSetup) { const ids = new Set(activeSetup.trades.map((t) => t.id)); return entries.filter((e) => ids.has(e.id)); }
    return entries;
  }, [entries, effLens, activeSetup, activeLessonId]);

  const tree = useMemo(() => buildTree(base), [base]);
  const scoped = useMemo(() => (path ? base.filter((e) => e.date.startsWith(path)) : base), [base, path]);
  const filtered = useMemo(() => {
    if (replayStatusFilter !== "all" || windowFilter !== "all") return [];
    const selectedSetupName = strategyFilter !== "all" && strategyFilter !== "none"
      ? playbook.find((s) => s.id === strategyFilter)?.name
      : undefined;
    const byStrategy =
      strategyFilter === "all" || effLens.kind === "setup"
        ? scoped
        : strategyFilter === "none"
          ? scoped.filter((e) => !e.setupId && !e.setup?.trim())
          : scoped.filter(
              (e) =>
                e.setupId === strategyFilter ||
                (selectedSetupName ? e.setup === selectedSetupName : e.setup === strategyFilter),
            );
    const byMistake = mistake === "all" ? byStrategy
      : mistake === "any" ? byStrategy.filter((e) => mistakesOfEntry(e).length > 0)
      : mistake === "none" ? byStrategy.filter((e) => mistakesOfEntry(e).length === 0)
      : byStrategy.filter((e) => hasMistake(e, mistake));
    const challenges = settings.challenges ?? [];
    const byFirm =
      firmFilter === "all"
        ? byMistake
        : firmFilter === "real"
          ? byMistake.filter((e) => {
              if (!e.challengeId) return true;
              const ch = challenges.find((c) => c.id === e.challengeId);
              return !ch || (!ch.firmId && !ch.firmName);
            })
          : byMistake.filter((e) => {
              if (!e.challengeId) return false;
              const ch = challenges.find((c) => c.id === e.challengeId);
              return Boolean(ch && (ch.firmId === firmFilter || ch.firmName === firmFilter));
            });
    return sortEntries(filterEntries(byFirm, { outcome, instrument, query }), sort);
  }, [scoped, playbook, effLens.kind, strategyFilter, firmFilter, windowFilter, replayStatusFilter, settings.challenges, mistake, outcome, instrument, query, sort]);

  const strategyOptions = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; color: string }>();
    for (const st of playbook) {
      seen.set(st.id, { id: st.id, name: st.name, color: strategyColor(st) });
    }
    for (const sess of replaySessions) {
      const resolved = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
      if (resolved && !seen.has(resolved.id)) seen.set(resolved.id, resolved);
    }
    return [...seen.values()];
  }, [playbook, replaySessions]);

  const firmOptions = useMemo(
    () => buildFirmFilterOptions([...replaySessions, ...(settings.challenges ?? [])]),
    [replaySessions, settings.challenges],
  );
  const windowOptions = useMemo(() => buildWindowFilterOptions(replaySessions), [replaySessions]);

  const effectiveStrategy = effLens.kind === "setup" ? effLens.id : strategyFilter;
  const filteredReplays = useMemo(() => {
    if (effLens.kind !== "all" && effLens.kind !== "setup" && effLens.kind !== "replays") return [];
    let list = filterSessions(replaySessions, query, "recent", replayStatusFilter, effectiveStrategy, firmFilter, windowFilter);
    if (instrument !== "all") list = list.filter((s) => s.instruments.includes(instrument));
    if (outcome === "win") list = list.filter((s) => s.netPnl > 0);
    else if (outcome === "loss") list = list.filter((s) => s.netPnl < 0);
    else if (outcome === "flat") list = list.filter((s) => s.netPnl === 0);
    if (path) list = list.filter((s) => s.dateRange.start.slice(0, 10).startsWith(path));
    return list;
  }, [replaySessions, effLens.kind, query, replayStatusFilter, effectiveStrategy, firmFilter, windowFilter, instrument, outcome, path]);

  const folderNodes = useMemo(() => childrenOf(buildTree(filtered, sort === "oldest"), path), [filtered, sort, path]);
  const summary = useMemo(() => summarize(filtered), [filtered]);
  const instruments = useMemo(() => {
    const set = new Set(entries.map((e) => e.instrument));
    for (const s of replaySessions) for (const sym of s.instruments) set.add(sym);
    return [...set].filter((i) => i !== "—").sort();
  }, [entries, replaySessions]);
  const reviewCount = useMemo(() => entries.filter(needsReview).length, [entries]);

  // If the folder you're in empties out (deleted trades), step back up.
  useEffect(() => { if (path && !base.some((e) => e.date.startsWith(path))) setPath(parentPath(path)); }, [base, path, setPath]);

  const searching = query.trim().length > 0;
  const chronological = sort === "newest" || sort === "oldest";
  const rootTitle = effLens.kind === "replays" ? "Replays" : effLens.kind === "review" ? "Needs review" : effLens.kind === "setup" ? activeSetup?.setup.name ?? "Journal" : effLens.kind === "lesson" ? (activeLessonId && lessonById.get(activeLessonId)?.title) || "Lesson" : effLens.kind === "mistake" ? activeMistake?.label ?? MISTAKE_BY_KEY.get(effLens.key)?.label ?? "Mistake" : effLens.kind === "ids" ? effLens.label : "Journal";
  const title = path ? pathLabel(path) : rootTitle;
  const filtersActive =
    outcome !== "all" ||
    instrument !== "all" ||
    strategyFilter !== "all" ||
    firmFilter !== "all" ||
    windowFilter !== "all" ||
    replayStatusFilter !== "all" ||
    mistake !== "all" ||
    searching;

  const crumbs: Crumb[] = useMemo(() => {
    const out: Crumb[] = [{ label: rootTitle, onClick: () => setPath("") }];
    if (path.length >= 4) out.push({ label: path.slice(0, 4), onClick: () => setPath(path.slice(0, 4)) });
    if (path.length >= 7) out.push({ label: pathLabel(path.slice(0, 7)).split(" ")[0], onClick: () => setPath(path.slice(0, 7)) });
    if (path.length === 10) out.push({ label: pathLabel(path), onClick: () => setPath(path) });
    return out;
  }, [rootTitle, path, setPath]);

  // ── refs / layout plumbing ────────────────────────────────────
  const searchRef = useRef<HTMLInputElement>(null);
  const tbRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const bottomSentinelRef = useRef<HTMLDivElement>(null);
  const [tbH, setTbH] = useState(52);
  const [scrolled, setScrolled] = useState(false);
  const [scrolledToBottom, setScrolledToBottom] = useState(false);
  useEffect(() => {
    const el = tbRef.current; if (!el) return;
    const ro = new ResizeObserver(() => setTbH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = sentinelRef.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setScrolled(!e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    const el = bottomSentinelRef.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setScrolledToBottom(e.isIntersecting), { threshold: 0.1, rootMargin: "80px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // ── selection helpers ─────────────────────────────────────────
  const selectedCount = useMemo(() => entries.filter((e) => selectedIds.has(e.id)).length, [entries, selectedIds]);
  const allInView = filtered.length > 0 && filtered.every((e) => selectedIds.has(e.id));
  const exitSelect = useCallback(() => { setSelectMode(false); setSelectedIds(new Set()); anchorRef.current = null; }, []);
  const toggleAll = () => setSelectedIds((prev) => {
    const next = new Set(prev);
    if (filtered.every((e) => next.has(e.id))) filtered.forEach((e) => next.delete(e.id)); else filtered.forEach((e) => next.add(e.id));
    return next;
  });
  const onToggle = useCallback((entry: JournalEntry, shift: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const a = anchorRef.current ? filtered.findIndex((e) => e.id === anchorRef.current) : -1;
      const b = filtered.findIndex((e) => e.id === entry.id);
      if (shift && a >= 0 && b >= 0) { const [lo, hi] = a < b ? [a, b] : [b, a]; for (let i = lo; i <= hi; i++) next.add(filtered[i].id); }
      else if (next.has(entry.id)) next.delete(entry.id); else next.add(entry.id);
      return next;
    });
    anchorRef.current = entry.id;
  }, [filtered]);

  // ── navigation actions ────────────────────────────────────────
  const goUp = () => { haptic.selection(); setPath(parentPath(path)); };
  const clearFilters = () => {
    setQuery("");
    setOutcome("all");
    setInstrument("all");
    setStrategyFilter("all");
    setFirmFilter("all");
    setWindowFilter("all");
    setReplayStatusFilter("all");
    setMistake("all");
  };
  const jumpToDate = (date: string) => {
    if (!date || entries.length === 0) return;
    const all = [...new Set(entries.map((e) => e.date))].sort();
    const target = [...all].reverse().find((d) => d <= date) ?? all[0];
    setLens({ kind: "all" }); clearFilters(); setSort("newest");
    setPath(view === "folders" ? target : target.slice(0, 7));
    haptic.selection();
    if (view !== "folders") requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`day-${target}`)?.scrollIntoView({ behavior: "smooth", block: "start" })));
  };
  const toggleSidebar = () => { if (wide) setCollapsed((c) => !c); else setMobileNav(true); };

  // ── keyboard ──────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable;
      if (typing || moving) return;
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === "Escape" && selectMode && !viewingId) exitSelect();
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a" && selectMode) { e.preventDefault(); setSelectedIds(new Set(filtered.map((x) => x.id))); }
      else if (e.key === "Backspace" && path && !viewingId && !editing && !deleting) { e.preventDefault(); setPath(parentPath(path)); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectMode, viewingId, editing, deleting, moving, path, filtered, exitSelect, setPath]);

  // ── review sheet ──────────────────────────────────────────────
  const viewing = entries.find((e) => e.id === viewingId) ?? null;
  const viewIndex = viewingId ? filtered.findIndex((e) => e.id === viewingId) : -1;
  const stepView = (d: 1 | -1) => { const n = filtered[viewIndex + d]; if (n) { haptic.selection(); setViewingId(n.id); } };
  const onOpen = useCallback((e: JournalEntry) => setViewingId(e.id), []);
  const onContext = useCallback((entry: JournalEntry, x: number, y: number) => setMenu({ entry, x, y }), []);

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteBusy(true);
    const t0 = Date.now();
    try {
      await useApp.getState().deleteEntry(deleting.id);
      if (!persistFailedSince(t0)) toast.success("Entry deleted");
      setViewingId(null); setDeleting(null);
    } catch { toast.error("Could not delete the entry"); } finally { setDeleteBusy(false); }
  };
  const confirmBulkDelete = async () => {
    const ids = entries.filter((e) => selectedIds.has(e.id)).map((e) => e.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    const t0 = Date.now();
    try {
      const removed = await useApp.getState().deleteEntries(ids);
      if (!persistFailedSince(t0)) toast.success(`${removed} ${removed === 1 ? "entry" : "entries"} deleted`);
      setBulkOpen(false); exitSelect();
    } catch { toast.error("Could not delete the selected entries"); } finally { setBulkBusy(false); }
  };

  const rowProps: RowProps = { money, selectMode, selectedIds, onOpen, onToggle, onContext };
  const reviewActions = useMemo(() => ({
    openTrade: (id: string) => setViewingId(id),
    openMistake: (key: string) => { setReturnTo(effLensKindRef.current === "monthly" ? "monthly" : "weekly"); setLens({ kind: "mistake", key }); setPath(""); },
    openIds: (ids: string[], label: string) => { setReturnTo(effLensKindRef.current === "monthly" ? "monthly" : "weekly"); setLens({ kind: "ids", ids, label }); setPath(""); },
    openWeek: (monday: string) => { setReviewWeek(monday); setLens({ kind: "weekly" }); setPath(""); },
  }), [setPath]);
  const effLensKindRef = useRef<string>("all");
  effLensKindRef.current = effLens.kind;
  const sidebar = (
    <SidebarContent
      total={entries.length} review={reviewCount} replayCount={replaySessions.length} tree={tree} path={path} lens={effLens}
      setups={setupInfos.map((i) => ({ id: i.setup.id, name: i.setup.name, count: i.trades.length, color: strategyColor(i.setup) }))}
      lessons={lessonInfos.list}
      mistakes={mistakeGroups.map((g) => ({ key: g.key, label: g.label, count: g.count }))}
      onLens={(l) => { setReturnTo(null); setLens(l); }} onPath={setPath}
    />
  );

  // ── content ───────────────────────────────────────────────────
  const empty = entries.length === 0 && filteredReplays.length === 0;
  const showFolders = view === "folders" && !searching && path.length < 10 && effLens.kind !== "replays";
  const replaySection = filteredReplays.length > 0 ? (
    <section className={cn(filtered.length > 0 && "mt-8 border-t border-line-soft pt-6")}>
      {effLens.kind !== "replays" && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[12.5px] font-semibold uppercase tracking-[0.06em] text-faint">
            Backtest replays · {filteredReplays.length}
          </h2>
          <Link href="/backtesting" className="text-[12.5px] font-medium text-gold hover:opacity-80">
            View all
          </Link>
        </div>
      )}
      <div className="grid gap-2.5 sm:grid-cols-2">
        {filteredReplays.map((sess) => {
          const st = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
          return (
            <button
              key={sess.id}
              type="button"
              onClick={() => router.push(`/backtesting/session?id=${sess.id}`)}
              className="group flex flex-col justify-between gap-3 rounded-[14px] border border-line bg-surface p-4 text-left transition-colors hover:border-line-strong hover:bg-raised"
            >
              <div className="flex w-full items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
                    {sess.sessionName}
                  </p>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {sess.instruments.join(" + ")} · {sess.timeframe} · {fmtDay(sess.dateRange.start)}
                    {sess.failureReason ? ` · ${sess.failureReason}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <ReplaySessionPills session={sess} />
                  {st && (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-well px-2.5 py-0.5 text-[11.5px] font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: st.color }} />
                      <span className="max-w-[110px] truncate">{st.name}</span>
                    </span>
                  )}
                </div>
              </div>
              <div className="flex w-full items-baseline justify-between gap-2 text-[12.5px]">
                <span className="text-muted tabular-nums">
                  {sess.totalTrades} {sess.totalTrades === 1 ? "trade" : "trades"} · {Math.round(sess.winRate)}% win
                </span>
                <span className={cn("font-semibold tabular-nums", sess.netPnl > 0 ? "text-profit" : sess.netPnl < 0 ? "text-loss" : "text-ink")}>
                  {money(sess.netPnl)}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  ) : null;

  let content: React.ReactNode;
  if (empty) {
    content = <EmptyState icon={<Sym name="book" className="h-7 w-7" />} title="Your journal awaits its first page" body="Log today's session — result, R multiple, screenshots — and the analytics start building themselves." />;
  } else if (effLens.kind === "replays") {
    content = filteredReplays.length > 0 ? replaySection : (
      <EmptyState
        icon={<Sym name="search" className="h-6 w-6" />}
        title="No matching replays"
        body="Try another search or clear the active strategy filter."
        action={filtersActive ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
      />
    );
  } else if (filtered.length === 0 && filteredReplays.length === 0) {
    content = (
      <EmptyState
        icon={<Sym name="search" className="h-6 w-6" />}
        title={effLens.kind === "review" && !filtersActive ? "All caught up" : "Nothing matches"}
        body={effLens.kind === "review" && !filtersActive ? "Every trade in this view has been reviewed." : "Try another word, or clear the filters."}
        action={filtersActive ? <Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button> : undefined}
      />
    );
  } else if (showFolders) {
    content = <FolderList nodes={folderNodes} money={money} onOpen={(k) => { haptic.selection(); setPath(k); }} />;
  } else {
    content = (
      <>
        {filtered.length > 0 && <Timeline entries={filtered} layout={view === "grid" ? "grid" : "list"} grouped={chronological && !searching} p={rowProps} />}
        {replaySection}
      </>
    );
  }

  return (
    <div ref={rootRef} className="flex min-h-[calc(100dvh-4rem)]" style={{ "--tb": `${tbH}px` } as CSSProperties}>
      {/* Sidebar — desktop */}
      {wide && (
        <aside className={cn("shrink-0 overflow-hidden transition-[width] duration-300 ease-[cubic-bezier(.32,.72,0,1)]", collapsed ? "w-0" : "w-[236px]")} aria-hidden={collapsed}>
          <div className="sticky top-0 h-[100dvh] w-[236px] overflow-y-auto pr-3 pt-1">{sidebar}</div>
        </aside>
      )}

      {/* Sidebar — small screens */}
      <AnimatePresence>
        {mobileNav && !wide && (
          <div className="fixed inset-0 z-50">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setMobileNav(false)} className="absolute inset-0 bg-black/35 backdrop-blur-[2px] dark:bg-black/60" />
            <motion.div initial={{ x: "-100%" }} animate={{ x: 0 }} exit={{ x: "-100%" }} transition={{ duration: 0.35, ease: EASE }} className="absolute inset-y-0 left-0 w-[280px] overflow-y-auto border-r border-line bg-surface/95 pt-4 shadow-2xl backdrop-blur-2xl dark:border-line-strong dark:bg-overlay/95">
              {sidebar}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <main className="min-w-0 flex-1 pb-28">
        <div ref={sentinelRef} className="h-px" aria-hidden />
        <div ref={tbRef} className={cn("sticky top-0 z-30 border-b bg-canvas/80 backdrop-blur-xl transition-colors duration-200", scrolled ? "border-line-soft" : "border-transparent")}>
          {inReview ? (
            <div className="mx-auto flex w-full max-w-[960px] items-center justify-between gap-2 py-2">
              <div className="flex items-center gap-0.5">
                <IconButton label="Toggle sidebar" icon="sidebar" onClick={toggleSidebar} />
                <span className="ml-2 text-[14px] font-semibold text-ink">{effLens.kind === "weekly" ? "Weekly review" : "Monthly review"}</span>
              </div>
              <button
                type="button"
                onClick={() => { haptic.selection(); setLens({ kind: "all" }); }}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-ink/[0.055] px-3 text-[13px] font-medium text-muted outline-none transition-colors hover:bg-ink/[0.09] hover:text-ink active:scale-95"
              >
                <Sym name="chevronLeft" className="h-3.5 w-3.5" strokeWidth={2} />
                <span>All trades</span>
              </button>
            </div>
          ) : <JournalToolbar
            view={view} onView={setView} crumbs={crumbs} onUp={path ? goUp : undefined} onSidebar={toggleSidebar}
            query={query} onQuery={setQuery} searchRef={searchRef}
            outcome={outcome} onOutcome={setOutcome} instrument={instrument} instruments={instruments} onInstrument={setInstrument}
            strategy={strategyFilter} strategies={strategyOptions} onStrategy={setStrategyFilter}
            firm={firmFilter} firms={firmOptions} onFirm={setFirmFilter}
            replayWindow={windowFilter} replayWindows={windowOptions} onReplayWindow={setWindowFilter}
            replayStatus={replayStatusFilter} onReplayStatus={replaySessions.length > 0 ? setReplayStatusFilter : undefined}
            mistake={mistake} mistakes={mistakeGroups.map((g) => ({ key: g.key, label: g.label, count: g.count }))} onMistake={setMistake}
            sort={sort} onSort={setSort} onJump={jumpToDate}
            selectMode={selectMode} onSelectMode={() => (selectMode ? exitSelect() : setSelectMode(true))} canSelect={entries.length > 0 && !showFolders && effLens.kind !== "replays"}
          />}
        </div>

        {inReview && (
          <ReviewsPanel
            kind={effLens.kind === "monthly" ? "monthly" : "weekly"} onKind={(k) => setLens({ kind: k })}
            week={reviewWeek} onWeek={setReviewWeek} month={reviewMonth} onMonth={setReviewMonth} actions={reviewActions}
          />
        )}
        {!inReview && (
          <header className="pb-5 pt-5 sm:pt-7">
            {returnTo && (
              <button type="button" onClick={() => { setLens({ kind: returnTo }); setReturnTo(null); }} className="mb-2 -ml-1.5 inline-flex items-center gap-1 rounded-lg px-1.5 py-1 text-[14px] font-medium text-gold outline-none transition-[background-color,transform] hover:bg-gold/10 focus-visible:ring-2 focus-visible:ring-gold-strong/50 active:scale-95">
                <Sym name="chevronLeft" className="h-4 w-4" strokeWidth={2} />Back to {returnTo === "weekly" ? "weekly" : "monthly"} review
              </button>
            )}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
              <h1 className="font-display text-[32px] font-semibold tracking-[-0.03em] text-ink sm:text-[36px]">{searching ? "Search" : title}</h1>
              {!returnTo && !activeSetup && !activeLessonId && !path && (
                <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0 sm:flex-nowrap">
                  <Button variant="outline" size="sm" onClick={() => setLens({ kind: "weekly" })}><Sym name="calendar" className="mr-1.5 h-4 w-4" />Weekly review</Button>
                  <Button variant="outline" size="sm" onClick={() => setLens({ kind: "monthly" })}><Sym name="chart" className="mr-1.5 h-4 w-4" />Monthly review</Button>
                </div>
              )}
              {activeSetup && !path && (
                <Button variant="outline" size="sm" onClick={() => setOpenSetupId(activeSetup.setup.id)}>Setup details</Button>
              )}
              {activeLessonId && !path && (
                <Link href={`/lessons/${activeLessonId}`} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-line bg-raised px-3 text-[13.5px] font-medium text-ink transition-[border-color,transform] hover:border-line-strong active:scale-[0.97]">
                  <Sym name="book" className="h-4 w-4" />Open lesson
                </Link>
              )}
            </div>
            <p className="mt-1 text-[14.5px] text-muted">
              {effLens.kind === "replays" ? (
                filteredReplays.length === 0
                  ? "No replays"
                  : `${filteredReplays.length} ${filteredReplays.length === 1 ? "replay" : "replays"}`
              ) : summary.count === 0 ? (
                filteredReplays.length > 0
                  ? `No logged trades · ${filteredReplays.length} ${filteredReplays.length === 1 ? "replay" : "replays"}`
                  : "No trades"
              ) : (
                <>
                  <span className={cn("font-semibold tabular-nums", summary.net > 0 ? "text-profit" : summary.net < 0 ? "text-loss" : "text-ink")}>{money(summary.net)}</span>
                  {` across ${summary.count} ${summary.count === 1 ? "trade" : "trades"}. ${pct(summary.wins, summary.count)} won${summary.avgR != null ? `, ${summary.avgR > 0 ? "+" : ""}${summary.avgR.toFixed(2)}R on average` : ""}.`}
                </>
              )}
              {searching && path && (
                <> Searching in {pathLabel(path)}. <button type="button" onClick={() => setPath("")} className="font-medium text-gold hover:opacity-75">Search all</button></>
              )}
              {filtersActive && !searching && <> <button type="button" onClick={clearFilters} className="font-medium text-gold hover:opacity-75">Clear filters</button></>}
            </p>
          </header>
        )}

        {!inReview && <AnimatePresence mode="wait" initial={false} custom={dirRef.current}>
          <motion.div
            key={`${view}:${showFolders ? path : "flat"}:${effLens.kind}`}
            custom={dirRef.current}
            variants={{ in: (d: number) => ({ opacity: 0, x: showFolders ? d * 28 : 0, y: showFolders ? 0 : 6 }), on: { opacity: 1, x: 0, y: 0 }, out: (d: number) => ({ opacity: 0, x: showFolders ? -d * 20 : 0, transition: { duration: 0.12 } }) }}
            initial="in" animate="on" exit="out" transition={SPRING}
            className=""
          >
            {content}
          </motion.div>
        </AnimatePresence>}

        {/* Bottom Sentinel & Terminal AI Bridge (revealed when scrolled to bottom) */}
        <div ref={bottomSentinelRef} className="h-6 w-full pointer-events-none" aria-hidden />
        <TerminalBridge visible={scrolledToBottom} />
      </main>

      {/* Selection bar */}
      <AnimatePresence>
        {selectMode && (
          <motion.div
            initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 24 }} transition={SPRING}
            className="fixed bottom-[calc(var(--tabbar-h)+0.75rem)] left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-[16px] bg-surface/90 p-1.5 pl-4 shadow-[0_12px_40px_-8px_rgb(0_0_0/0.3),0_0_0_0.5px_rgb(0_0_0/0.12)] backdrop-blur-2xl md:bottom-6"
          >
            <p className="mr-2 text-[14px] text-muted"><b className="font-semibold text-ink">{selectedCount}</b> selected</p>
            <button type="button" onClick={toggleAll} className="h-8 rounded-[10px] px-3 text-[14px] font-medium text-gold transition-colors hover:bg-gold/10 active:scale-[0.97]">{allInView ? "Deselect all" : "Select all"}</button>
            <button type="button" disabled={selectedCount === 0} onClick={() => setBulkOpen(true)} className="flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[14px] font-medium text-loss transition-[background-color,transform] hover:bg-loss/10 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-30">
              <Sym name="trash" className="h-4 w-4" />Delete
            </button>
            <button type="button" onClick={exitSelect} aria-label="Done selecting" className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.06]"><Sym name="xmark" className="h-4 w-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Context menu */}
      <AnimatePresence>
        {menu && (
          <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
            <MenuItem icon="book" onClick={() => { setViewingId(menu.entry.id); setMenu(null); }}>Open</MenuItem>
            <MenuItem icon="pencil" onClick={() => { setEditing(menu.entry); setMenu(null); }}>Edit entry</MenuItem>
            <MenuItem icon="folder" onClick={() => { setMoving(menu.entry); setMenu(null); }}>Move to challenge…</MenuItem>
            <MenuItem icon="link" onClick={() => { setLinkingId(menu.entry.id); setMenu(null); }}>Link a lesson…</MenuItem>
            <MenuItem icon="check" onClick={() => { setSelectMode(true); setSelectedIds(new Set([menu.entry.id])); anchorRef.current = menu.entry.id; setMenu(null); }}>Select</MenuItem>
            <MenuDivider />
            <MenuItem icon="trash" danger onClick={() => { setDeleting(menu.entry); setMenu(null); }}>Delete</MenuItem>
          </ContextMenu>
        )}
      </AnimatePresence>

      {/* Setup details */}
      {openSetupId && (() => {
        const info = setupInfos.find((i) => i.setup.id === openSetupId);
        if (!info) return null;
        return (
          <SetupDetail
            key={`${info.setup.id}:${info.setup.updatedAt}`}
            setup={info.setup} trades={info.trades} onClose={() => setOpenSetupId(null)}
            onEdit={() => { setOpenSetupId(null); toast.info("Edit this setup in the Trading Lab", "The Lab has the full setup editor."); }}
            onDelete={() => { setOpenSetupId(null); setLens({ kind: "all" }); void useApp.getState().deleteSetup(info.setup.id); }}
          />
        );
      })()}

      <EntryDetailModal
        open={!!viewing && !editing && !deleting} onClose={() => setViewingId(null)} entry={viewing}
        position={viewIndex >= 0 ? { index: viewIndex, total: filtered.length } : undefined} onStep={stepView}
        onEdit={(e) => setEditing(e)} onMove={(e) => { setViewingId(null); setMoving(e); }} onDelete={(e) => setDeleting(e)}
      />
      {editing && <EntryFormModal open onClose={() => setEditing(null)} entry={editing} />}
      <MoveToChallengeModal open={!!moving} entry={moving} onClose={() => setMoving(null)} />
      <LessonPicker open={!!linkingId} entry={entries.find((e) => e.id === linkingId) ?? null} onClose={() => setLinkingId(null)} />

      <ConfirmDialog
        open={!!deleting} onClose={() => setDeleting(null)} onConfirm={() => void confirmDelete()} busy={deleteBusy}
        title="Delete this entry?"
        body={deleting ? `${deleting.date} · ${formatSignedMoney(deleting.pnl, settings.currency, { masked: hideBalances })} will be permanently removed along with its screenshots.` : ""}
      />
      <ConfirmDialog
        open={bulkOpen} onClose={() => setBulkOpen(false)} onConfirm={() => void confirmBulkDelete()} busy={bulkBusy}
        title={`Delete ${selectedCount} ${selectedCount === 1 ? "entry" : "entries"}?`}
        body="These trades are permanently removed along with their screenshots, reviews and Practise history. This cannot be undone."
        confirmLabel={`Delete ${selectedCount}`}
      />
    </div>
  );
}
