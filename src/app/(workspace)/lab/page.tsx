"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { ArrowLeftIcon, PlusIcon } from "@/components/ui/icons";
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

/**
 * Trading Lab — Dedicated Environments:
 *   - Overview    (Full-viewport Command Centre + scroll-blurred transition into Spatial Hub)
 *   - Accounts    (22 Prop Firm Presets, Room-to-Fail, Daily Loss, Consistency, Cards/List)
 *   - Fee Tracker (Prop Net, Cumulative Crossover Chart, Renewals, Ledger & CSV Export)
 *   - Playbook    (Setups, Rules, Per-setup Stats)
 * Note: Backtesting is an independent sidebar destination (`/backtesting`).
 */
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

  const showEmpty = entryCount === 0 && setups.length === 0;
  const inWorkspace = tab !== "overview";

  return (
    <div className="relative isolate w-full pb-28 sm:pb-20">
      <div className="lab-ambient" aria-hidden />
      {/* Floating Apple-inspired Glass Navigation Capsule inside dedicated workspaces */}
      <AnimatePresence>
        {inWorkspace && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.96 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="sticky top-3 z-40 mb-6 flex justify-center"
          >
            <nav
              aria-label="Trading Lab environments"
              className="lab-glass-capsule inline-flex max-w-full items-center gap-1 overflow-x-auto p-2 [scrollbar-width:none]"
            >
              <button
                type="button"
                onClick={() => setTab("overview")}
                className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3.5 text-[12.5px] font-medium text-muted transition-[color,background-color,transform] hover:bg-well hover:text-ink active:scale-95"
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Overview</span>
              </button>

              <span className="h-4 w-px shrink-0 bg-line" aria-hidden />

              {TABS.filter((t) => t.id !== "overview").map((t) => {
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    aria-current={active ? "page" : undefined}
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "relative isolate shrink-0 rounded-full px-4 py-2 text-[13px] font-medium transition-[color,transform] active:scale-95",
                      active ? "text-gold-deep dark:text-gold" : "text-muted hover:text-ink",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="lab-capsule-thumb"
                        transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
                        className="absolute inset-0 -z-10 rounded-full border border-gold/35 bg-gold/[0.12] shadow-sm"
                      />
                    )}
                    {t.label}
                  </button>
                );
              })}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Playbook Search / Header bar when inside Playbook */}
      {tab === "setups" && (
        <div className="mb-6 space-y-4">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="font-display text-[32px] font-semibold tracking-[-0.03em] text-ink sm:text-[40px]">
                Playbook
              </h2>
              <p className="mt-1 text-[14.5px] text-muted">
                Defined setups, execution checklists, and per-model statistics.
              </p>
            </div>
            <button type="button" onClick={lab.newSetup} className={cn(btnPrimary, "h-11 rounded-full px-5")}>
              <PlusIcon className="h-4 w-4" />
              New setup
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="w-full sm:w-64">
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
              dirty={setupSort !== "playbook"}
              groups={setupMenuGroups}
              onReset={() => setSetupSort("playbook")}
            />
          </div>
        </div>
      )}

      {/* Accounts Search bar */}
      {tab === "accounts" && (
        <div className="mb-4 max-w-xs">
          <SearchField
            inputRef={inputRef}
            pill
            value={query}
            onChange={setQuery}
            placeholder="Search accounts or firms"
          />
        </div>
      )}

      {/* Environment Content with smooth spatial depth transition */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={tab}
          initial={reduce ? false : { opacity: 0, y: 8, scale: 0.992 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.994 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        >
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
              query={query}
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
              query={query}
              sort={setupSort}
              onClear={() => {
                setQuery("");
                setSetupSort("playbook");
              }}
            />
          )}
          {tab === "pass-odds" && <PassOddsView />}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
