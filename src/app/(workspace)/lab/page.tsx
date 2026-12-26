"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { PlusIcon } from "@/components/ui/icons";
import { LabProvider, useLab } from "@/components/lab/lab-overlays";
import { Overview } from "@/components/lab/overview";
import { SetupsView } from "@/components/lab/playbook";
import { AccountsView } from "@/components/lab/accounts-view";
import { FeeTrackerView } from "@/components/lab/fee-tracker-view";
import { PassOddsView } from "@/components/lab/pass-odds-view";
import {
  FilterSortMenu,
  SearchField,
  btnPrimary,
  type MenuGroup,
} from "@/components/lab/lab-ui";
import {
  SETUP_SORTS,
  TABS,
  TAB_HASH,
  buildChallengeInfos,
  buildSetupInfos,
  tabFromHash,
  type LabTab,
  type SetupSort,
} from "@/components/lab/lab-model";
import "@/components/lab/lab.css";

/** Survives navigating within the session so Lab remembers the active environment. */
let remembered: LabTab = "overview";

export default function LabPage() {
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const playbook = settings.playbook;
  const challengeList = settings.challenges;
  const feeLedger = settings.feeLedger;
  const primaryId = settings.primaryChallengeId ?? null;

  const setups = useMemo(() => buildSetupInfos(playbook ?? [], entries), [playbook, entries]);
  const challenges = useMemo(
    () => buildChallengeInfos(challengeList ?? [], entries, primaryId, feeLedger ?? []),
    [challengeList, entries, primaryId, feeLedger],
  );

  return (
    <LabProvider setups={setups} challenges={challenges}>
      <Lab setups={setups} challenges={challenges} entryCount={entries.length} />
    </LabProvider>
  );
}

function Lab({
  setups,
  challenges,
  entryCount,
}: {
  setups: ReturnType<typeof buildSetupInfos>;
  challenges: ReturnType<typeof buildChallengeInfos>;
  entryCount: number;
}) {
  const lab = useLab();
  const router = useRouter();
  const reduce = useReducedMotion();

  const sessions = useBacktest((s) => s.sessions);
  const loadSessionList = useBacktest((s) => s.loadSessionList);
  useEffect(() => {
    void loadSessionList();
  }, [loadSessionList]);

  const [tab, setTabState] = useState<LabTab>(remembered);

  useLayoutEffect(() => {
    const syncHash = () => {
      const h = window.location.hash.replace(/^#/, "").toLowerCase();
      if (h === "backtesting" || h === "backtests") {
        router.replace("/backtesting");
        return;
      }
      if (h === "accounts-new") {
        remembered = "accounts";
        setTabState("accounts");
        lab.newChallenge();
        window.history.replaceState(window.history.state, "", `${window.location.pathname}#accounts`);
        return;
      }
      const fromHash = tabFromHash(window.location.hash);
      if (fromHash) {
        remembered = fromHash;
        setTabState(fromHash);
      }
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, [lab, router]);

  const setTab = useCallback((t: LabTab) => {
    haptic.selection();
    remembered = t;
    setTabState(t);
    const h = TAB_HASH[t];
    window.history.pushState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}${h ? `#${h}` : ""}`,
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  useEffect(() => {
    const onPop = () => {
      const fromHash = tabFromHash(window.location.hash);
      const next = fromHash ?? "overview";
      remembered = next;
      setTabState(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const [queries, setQueries] = useState<Record<LabTab, string>>({
    overview: "",
    accounts: "",
    fees: "",
    setups: "",
    "pass-odds": "",
  });
  const query = queries[tab];
  const debouncedQuery = useDebouncedValue(query, 150);
  const setQuery = useCallback((v: string) => setQueries((q) => ({ ...q, [tab]: v })), [tab]);
  const [setupSort, setSetupSort] = useState<SetupSort>("playbook");

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (!inputRef.current) return;
      e.preventDefault();
      inputRef.current.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const setupMenuGroups: MenuGroup[] = useMemo(
    () => [{ label: "Sort by", value: setupSort, options: SETUP_SORTS, onChange: (id) => setSetupSort(id as SetupSort) }],
    [setupSort],
  );

  const primaryChallenge = useMemo(
    () => challenges.find((c) => c.primary)?.challenge ?? challenges[0]?.challenge ?? null,
    [challenges],
  );
  const accountLabel = primaryChallenge ? primaryChallenge.name : "All accounts";
  const showEmpty = entryCount === 0 && setups.length === 0;

  return (
    <div className="apple relative isolate mx-auto w-full max-w-[1440px] space-y-6 pb-28 sm:pb-20">
      <div className="lab-ambient" aria-hidden />

      {/* Page Header — mirrors Analytics rhythm */}
      <header className="ap-rise">
        <p className="ap-eyebrow">{accountLabel}</p>
        <h1 className="ap-title mt-1.5">Trading Lab</h1>
      </header>

      {/* Unified Top Navigation Rail — identical glass & solid gold pill language to Analytics */}
      <nav
        aria-label="Trading Lab sections"
        className="ap-dock ap-glass no-scrollbar ap-rise ap-rise-2"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-current={active ? "page" : undefined}
              onClick={() => setTab(t.id)}
              className={cn(
                active ? "text-on-gold font-semibold" : "text-muted hover:text-ink",
              )}
            >
              {active && (
                <motion.span
                  layoutId="lab-tab-pill"
                  className="ap-thumb"
                  transition={
                    reduce
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 460, damping: 36 }
                  }
                />
              )}
              {t.label}
            </button>
          );
        })}
      </nav>

      {/* Playbook Header & Pill Toolbar */}
      {tab === "setups" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
                Playbook
              </h2>
              <p className="mt-1 text-[14px] text-muted">
                Defined setups, execution checklists, and per-model statistics.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="w-full sm:w-56">
                <SearchField
                  inputRef={inputRef}
                  pill
                  value={query}
                  onChange={setQuery}
                  placeholder="Search setups"
                />
              </div>
              <FilterSortMenu
                label="Sort"
                pill
                dirty={setupSort !== "playbook"}
                groups={setupMenuGroups}
                onReset={() => setSetupSort("playbook")}
              />
              <button type="button" onClick={() => lab.newSetup()} className={cn(btnPrimary, "h-10 rounded-full px-4")}>
                <PlusIcon className="h-4 w-4" />
                New setup
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Workspace — immediate mount with subtle rise, zero blank flash */}
      <div key={tab} className="ap-rise">
        {tab === "overview" && (
          <Overview
            setups={setups}
            challenges={challenges}
            sessions={sessions}
            showEmpty={showEmpty}
            onTab={setTab}
          />
        )}
        {tab === "accounts" && (
          <AccountsView
            infos={challenges}
            query={debouncedQuery}
            onQueryChange={setQuery}
            searchRef={inputRef}
            onClear={() => setQuery("")}
            onLogFee={(kind, cid) => lab.openFeeModal(kind, cid)}
          />
        )}
        {tab === "fees" && (
          <FeeTrackerView
            onAddEntry={(kind, cid) => lab.openFeeModal(kind, cid)}
            onEditEntry={(entry) => lab.editFeeEntry(entry)}
          />
        )}
        {tab === "setups" && (
          <SetupsView
            infos={setups}
            query={debouncedQuery}
            sort={setupSort}
            onClear={() => {
              setQuery("");
              setSetupSort("playbook");
            }}
          />
        )}
        {tab === "pass-odds" && <PassOddsView onOpenAccounts={() => setTab("accounts")} />}
      </div>
    </div>
  );
}
