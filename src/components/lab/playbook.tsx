"use client";

import { useCallback, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { formatSignedMoney } from "@/lib/format";
import { useUi } from "@/lib/ui-store";
import { cn } from "@/lib/utils";
import { EmptyState, pnlClass } from "@/components/ui/misc";
import { FlaskIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import {
  KebabMenu,
  Monogram,
  ResultsLine,
  Segmented,
  StatusPill,
  btn,
  btnPrimary,
  plural,
} from "./lab-ui";
import {
  PLAYBOOK_TEMPLATES,
  SETUP_STAGE_FILTERS,
  SETUP_STAGE_META,
  filterSetups,
  fmtPct0,
  type SetupInfo,
  type SetupSort,
  type SetupStageFilter,
} from "./lab-model";
import { useLab } from "./lab-overlays";

/** The playbook: one card per setup. Click opens the detail sheet; ⋯ has quick actions. */
export function SetupsView({
  infos,
  query,
  sort,
  onClear,
}: {
  infos: SetupInfo[];
  query: string;
  sort: SetupSort;
  onClear: () => void;
}) {
  const lab = useLab();
  const [stageFilter, setStageFilter] = useState<SetupStageFilter>("live");

  const stageCounts = useMemo(() => {
    const counts = { live: 0, testing: 0, archived: 0, all: infos.length };
    for (const i of infos) counts[i.stage] += 1;
    return counts;
  }, [infos]);

  const stageOptions = useMemo(
    () =>
      SETUP_STAGE_FILTERS.map((f) => ({
        id: f.id,
        label: `${f.label} ${stageCounts[f.id]}`,
      })),
    [stageCounts],
  );

  const list = useMemo(
    () => filterSetups(infos, query, sort, stageFilter),
    [infos, query, sort, stageFilter],
  );
  const q = query.trim();

  if (infos.length === 0) {
    return (
      <div className="space-y-8">
        <EmptyState
          className="py-10"
          icon={<FlaskIcon className="h-7 w-7" />}
          title="No setups yet"
          body="A playbook of three to five A+ setups beats a head full of maybes. Start from scratch or pick a proven blueprint below."
          action={
            <button type="button" className={btnPrimary} onClick={() => lab.newSetup()}>
              <PlusIcon className="h-4 w-4" />
              New setup
            </button>
          }
        />

        <section aria-label="Starter templates" className="mx-auto max-w-4xl space-y-3">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Starter blueprints
            </h3>
            <span className="text-[12.5px] text-muted">One click pre-fills rules &amp; R:R</span>
          </div>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {PLAYBOOK_TEMPLATES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => lab.newSetup(t)}
                className="lb-card group text-left"
              >
                <div className="p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: t.color }}
                      />
                      <span className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                        {t.name}
                      </span>
                    </div>
                    <span className="inline-flex h-6 shrink-0 items-center rounded-full border border-gold/30 bg-gold/[0.08] px-2.5 text-[11.5px] font-medium text-gold-deep transition-colors group-hover:bg-gold/[0.16] dark:text-gold">
                      Use template
                    </span>
                  </div>
                  <p className="mt-2 text-[13.5px] leading-relaxed text-muted">{t.tagline}</p>
                  <div className="mt-3.5 flex flex-wrap items-center gap-2 text-[12px] text-faint">
                    <span>{t.rules.length} rules</span>
                    <span>·</span>
                    <span>Min {t.minRR}R</span>
                    <span>·</span>
                    <span>{t.sessions.join(", ")}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Stage filter pill strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={stageFilter}
          onChange={setStageFilter}
          options={stageOptions}
          label="Filter setups by stage"
          layoutId="playbook-stage-filter"
          size="sm"
        />
        <ResultsLine>
          {q
            ? `${plural(list.length, "result")} for “${q}”`
            : plural(list.length, "setup")}
        </ResultsLine>
      </div>

      {list.length === 0 ? (
        <EmptyState
          className="py-14"
          icon={<FlaskIcon className="h-7 w-7" />}
          title={q ? "No setups match" : `No ${stageFilter} setups`}
          body={
            q
              ? "Try a different search or switch stage."
              : "Switch to All setups or create a new setup in this stage."
          }
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {q && (
                <button type="button" className={btn} onClick={onClear}>
                  Clear search
                </button>
              )}
              {stageFilter !== "all" && (
                <button
                  type="button"
                  className={btn}
                  onClick={() => setStageFilter("all")}
                >
                  Show all ({infos.length})
                </button>
              )}
            </div>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <AnimatePresence initial={true} mode="popLayout">
            {list.map((info, i) => {
              const spanFull = list.length % 2 === 1 && i === list.length - 1;
              return (
                <PlaybookCardMotion
                  key={`${stageFilter}-${info.setup.id}`}
                  index={i}
                  spanFull={spanFull}
                >
                  <SetupCard info={info} showStagePill={stageFilter === "all"} />
                </PlaybookCardMotion>
              );
            })}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

const PB_EASE = [0.22, 1, 0.36, 1] as const;

function PlaybookCardMotion({
  index,
  spanFull,
  children,
}: {
  index: number;
  spanFull: boolean;
  children: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, transition: { duration: 0.14 } }}
      transition={
        reduce
          ? { duration: 0 }
          : { duration: 0.28, delay: index * 0.05, ease: PB_EASE }
      }
      className={cn("h-full min-w-0", spanFull && "md:col-span-2")}
    >
      {children}
    </motion.div>
  );
}

function SetupCard({
  info,
  showStagePill,
}: {
  info: SetupInfo;
  showStagePill: boolean;
}) {
  const lab = useLab();
  const reduce = useReducedMotion();
  const { setup, stage, rules, stats } = info;
  const stageMeta = SETUP_STAGE_META[stage];
  const hasTrades = stats.trades > 0;
  const showEdgeScore = hasTrades && info.edgeScore.tradeCount > 0;

  const expectancyValue =
    stats.expectancy != null ? formatSignedMoney(stats.expectancy) : "—";
  const expectancyTone =
    stats.expectancy != null && stats.expectancy !== 0
      ? pnlClass(stats.expectancy)
      : "text-ink";

  const complianceValue =
    stats.adherencePct != null ? `${Math.round(stats.adherencePct * 100)}%` : "—";

  const description = setup.strategy?.trim() || "";
  const footerText = showEdgeScore
    ? `${plural(rules.length, "rule")} · Edge ${Math.round(info.edgeScore.score)}`
    : plural(rules.length, "rule");

  const handlePointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (reduce || e.pointerType !== "mouse") return;
      const rect = e.currentTarget.getBoundingClientRect();
      e.currentTarget.style.setProperty("--mx", `${e.clientX - rect.left}px`);
      e.currentTarget.style.setProperty("--my", `${e.clientY - rect.top}px`);
    },
    [reduce],
  );

  return (
    <article className="pb-card" onPointerMove={handlePointerMove}>
      {/* 1. Header: avatar, text block centred against avatar, kebab top right */}
      <div className="flex items-center gap-3.5">
        <Monogram name={setup.name} />

        <div className="flex min-w-0 flex-1 flex-col justify-center">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 text-[16px] font-semibold leading-5 tracking-[-0.016em] text-ink">
              <button
                type="button"
                className="lb-hit"
                onClick={() => lab.openSetup(setup.id)}
                aria-label={`Open setup ${setup.name}`}
              >
                {setup.name}
              </button>
            </h3>
            {setup.version > 1 && (
              <span className="shrink-0 text-[12px] font-medium leading-4 tabular-nums text-muted">
                v{setup.version}
              </span>
            )}
            {showStagePill && (
              <StatusPill tone={stageMeta.tone}>{stageMeta.label}</StatusPill>
            )}
          </div>

          {description && (
            <p className="mt-0.5 text-[13px] leading-[18px] text-muted">
              {description}
            </p>
          )}
        </div>

        <KebabMenu
          className="lb-kebab-wrap self-start"
          label={`Actions for ${setup.name}`}
          items={[
            { label: "Edit setup", icon: <PencilIcon />, onClick: () => lab.editSetup(setup) },
            "divider",
            { label: "Delete setup", icon: <TrashIcon />, danger: true, onClick: () => lab.deleteSetup(setup) },
          ]}
        />
      </div>

      {hasTrades ? (
        <>
          {/* 2. Net P&L section: label, 8px gap, 32px hero value + trade count on same baseline right-aligned */}
          <div className="mt-6">
            <p className="text-[12px] font-medium leading-4 text-muted">Net P&amp;L</p>
            <div className="mt-2 flex items-baseline justify-between gap-4">
              <p
                className={cn(
                  "min-w-0 truncate text-[32px] font-semibold leading-none tracking-[-0.03em] tabular-nums",
                  pnlClass(stats.totalPnl),
                )}
              >
                {formatSignedMoney(stats.totalPnl)}
              </p>
              <p className="shrink-0 text-[13px] font-medium leading-4 tabular-nums text-muted">
                {plural(stats.trades, "trade")}
              </p>
            </div>
          </div>

          {/* 3. One thin divider */}
          <div className="mt-6 h-px w-full bg-[var(--eb-hairline)]" />

          {/* 4. Three equal columns spaced evenly across the wider card */}
          <dl className="mt-6 grid grid-cols-3 gap-6">
            <div className="min-w-0">
              <dt className="truncate text-[12px] font-medium leading-4 text-muted">Win rate</dt>
              <dd className="mt-2 truncate text-[15px] font-semibold leading-5 tabular-nums text-ink">
                {fmtPct0(stats.winRate)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="truncate text-[12px] font-medium leading-4 text-muted">Expectancy</dt>
              <dd className={cn("mt-2 truncate text-[15px] font-semibold leading-5 tabular-nums", expectancyTone)}>
                {expectancyValue}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="truncate text-[12px] font-medium leading-4 text-muted">Compliance</dt>
              <dd className="mt-2 truncate text-[15px] font-semibold leading-5 tabular-nums text-ink">
                {complianceValue}
              </dd>
            </div>
          </dl>

          {/* 5. Footer: muted text "6 rules · Edge 21" */}
          <p className="mt-auto pt-6 text-[12px] font-medium leading-4 tabular-nums text-muted">
            {footerText}
          </p>
        </>
      ) : (
        <>
          {/* Empty state: centered in the space between header and footer */}
          <div className="mt-6 flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <p className="text-[14px] font-medium text-muted">No trades yet</p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                useUi.getState().openNewEntryForSetup(setup.id);
              }}
              className="relative z-[2] inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--eb-hairline-strong)] bg-well px-4 text-[13px] font-medium text-ink transition-colors hover:bg-well-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold"
            >
              <PlusIcon className="h-3.5 w-3.5 text-muted" />
              Log first trade
            </button>
          </div>

          <p className="mt-auto pt-6 text-[12px] font-medium leading-4 tabular-nums text-muted">
            {footerText}
          </p>
        </>
      )}
    </article>
  );
}
