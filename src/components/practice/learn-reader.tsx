"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LESSON_M1L1_META } from "@/lib/practice/learn-m1l1";
import {
  enqueuePracticeItem,
  getLessonProgress,
  loadLearnStore,
  saveLessonProgress,
} from "@/lib/practice/learn-store";
import {
  ArrowDownIcon,
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  MARKET_STATES,
  MarketStateBadge,
  MarketStateIcon,
  type MarketStateId,
} from "@/components/practice/learn-icons";
import { launchPracticeReplay, M1L1_REPLAY_EXAMPLE_1 } from "@/lib/practice/replay-examples";

interface LearnReaderProps {
  onClose: () => void;
  onProgressChanged?: () => void;
}

const STATE_ORDER: MarketStateId[] = ["consolidation", "expansion", "retracement", "reversal"];

/**
 * Month 1, Lesson 1 — Graphic-Novel Illustrated Story (Step 2 Preview: Screens 1–5 + Recap).
 *
 * - Pure native scroll (zero Next/Back buttons).
 * - Full-screen dark canvas (#08080b); app sidebar and tabs hidden.
 * - Zero candlestick charts inside Learn; real candles open in Edgebook Replay via "Let's practice".
 * - Varied graphic-novel compositions across all 5 screens (never 3 in a row with the same layout).
 * - <= 25 words of storyteller narration per screen; fixed icon + color grammar per market state.
 */
export function LearnReader({ onClose, onProgressChanged }: LearnReaderProps) {
  const router = useRouter();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [chromeDim, setChromeDim] = useState(false);
  const [resumedToast, setResumedToast] = useState(false);

  // Screen 4 tap-a-picture question state ("wait" is correct, "row" is trap)
  const [choice, setChoice] = useState<"wait" | "row" | null>(null);

  // Lock background page scroll while the full-screen reader is open
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const store = loadLearnStore();
    const saved = getLessonProgress(store, LESSON_M1L1_META.id, "screen-1");
    if (saved.visitedSceneIds.length > 1) {
      setResumedToast(true);
      const t = setTimeout(() => setResumedToast(false), 2600);
      return () => {
        clearTimeout(t);
        document.body.style.overflow = prevOverflow;
      };
    }

    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Escape closes the full-screen overlay
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Smooth scroll progress + quiet top-bar fade while reading
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let fadeTimer: ReturnType<typeof setTimeout> | null = null;

    const onScroll = () => {
      const max = Math.max(1, el.scrollHeight - el.clientHeight);
      const pct = Math.min(1, Math.max(0, el.scrollTop / max));
      setProgress(pct);
      setChromeDim(false);
      if (fadeTimer) clearTimeout(fadeTimer);
      fadeTimer = setTimeout(() => setChromeDim(true), 1800);

      // Persist rough scene visit
      const idx = Math.min(5, Math.max(1, Math.round(pct * 5) + 1));
      const sceneId = `screen-${idx}`;
      saveLessonProgress(
        LESSON_M1L1_META.id,
        (prev) => ({
          ...prev,
          lastSceneId: sceneId,
          visitedSceneIds: prev.visitedSceneIds.includes(sceneId)
            ? prev.visitedSceneIds
            : [...prev.visitedSceneIds, sceneId],
        }),
        "screen-1",
      );
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    fadeTimer = setTimeout(() => setChromeDim(true), 2200);
    return () => {
      el.removeEventListener("scroll", onScroll);
      if (fadeTimer) clearTimeout(fadeTimer);
    };
  }, []);

  const handleTapPicture = (pick: "wait" | "row") => {
    setChoice(pick);
    const correct = pick === "wait";
    saveLessonProgress(
      LESSON_M1L1_META.id,
      (prev) => ({
        ...prev,
        checkpoints: {
          ...prev.checkpoints,
          "m1l1-screen4-wait": {
            status: correct ? "correct" : "retry",
            attempts: (prev.checkpoints["m1l1-screen4-wait"]?.attempts ?? 0) + 1,
            selectedOptionId: pick,
          },
        },
      }),
      "screen-1",
    );
    enqueuePracticeItem({
      lessonId: LESSON_M1L1_META.id,
      ideaId: "consolidation-wait",
      ideaTitle: "Wait in Consolidation",
      reason: correct ? "review" : "missed",
    });
    onProgressChanged?.();
  };

  const handleLaunchReplay = () => {
    onProgressChanged?.();
    launchPracticeReplay(router, M1L1_REPLAY_EXAMPLE_1);
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#08080b] text-[#f4efe4] selection:bg-[#e2be74]/25"
      role="dialog"
      aria-modal="true"
      aria-label={`${LESSON_M1L1_META.monthLabel} Lesson ${LESSON_M1L1_META.lessonNumber}: ${LESSON_M1L1_META.title}`}
    >
      {/* Slim fading top bar + thin gold progress line */}
      <header
        onMouseEnter={() => setChromeDim(false)}
        className={`pointer-events-none fixed inset-x-0 top-0 z-30 transition-opacity duration-500 ${
          chromeDim ? "opacity-30 hover:opacity-100" : "opacity-100"
        }`}
      >
        <div className="h-[2px] w-full bg-white/8">
          <div
            className="h-full bg-[#e2be74] transition-[width] duration-150"
            style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }}
          />
        </div>
        <div className="flex items-center justify-between px-5 py-3.5 sm:px-8">
          <span className="pointer-events-auto text-[12px] font-semibold tracking-[0.14em] uppercase text-[#e2be74]/90 drop-shadow">
            {LESSON_M1L1_META.monthLabel} · Lesson {LESSON_M1L1_META.lessonNumber}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lesson"
            className="pointer-events-auto inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/14 bg-[#08080b]/75 text-[#f4efe4]/85 backdrop-blur transition-colors hover:border-white/30 hover:text-[#f4efe4]"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Auto-fading "Resumed" toast */}
      {resumedToast && (
        <div
          role="status"
          className="pointer-events-none fixed top-14 left-1/2 z-40 -translate-x-1/2 rounded-full border border-[#e2be74]/30 bg-[#101118]/92 px-3.5 py-1 text-[12px] font-medium text-[#e2be74] shadow-lg backdrop-blur"
        >
          Resumed
        </div>
      )}

      {/* Pure native vertical scroll container */}
      <div
        ref={scrollRef}
        className="h-full w-full overflow-y-auto overflow-x-hidden scroll-smooth"
      >
        {/* ================================================================ */}
        {/* SCREEN 1 — FULL-BLEED LEFT (Edge-to-edge opening scene)          */}
        {/* ================================================================ */}
        <section className="relative flex min-h-[100svh] w-full items-center overflow-hidden bg-[#08080b]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/learn/month1-lesson1/screen-01-still-water.png"
            alt="Devon leans over a stone harbor bollard beside his wooden skiff as Nadia watches the shut lock gates"
            className="absolute inset-0 h-full w-full object-cover object-[72%_center]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080b] via-[#08080b]/72 to-transparent sm:via-[#08080b]/45"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#08080b] to-transparent"
          />

          <div className="relative z-10 w-full px-6 py-24 sm:px-14 lg:px-20">
            <div className="max-w-[28rem]">
              <div className="mb-5 inline-flex items-center gap-2 text-[#6ea8fe]">
                <MarketStateIcon state="consolidation" className="h-5 w-5" />
                <span className="h-[1px] w-10 bg-[#6ea8fe]/50" />
              </div>
              <p className="text-[clamp(1.65rem,3.1vw,2.65rem)] font-medium leading-[1.24] tracking-[-0.02em] text-[#f4efe4]">
                Devon wants his skiff through the lock before dawn. The basin sits dead still. He
                has no <span className="text-[#e2be74]">context</span> yet.
              </p>
            </div>
          </div>

          <div className="pointer-events-none absolute bottom-7 left-1/2 z-10 -translate-x-1/2 flex flex-col items-center gap-1.5 text-[#f4efe4]/45">
            <span className="text-[11px] tracking-[0.18em] uppercase">Scroll</span>
            <ArrowDownIcon className="h-4 w-4 animate-bounce" />
          </div>
        </section>

        {/* ================================================================ */}
        {/* SCREEN 2 — TWO-PANEL SPLIT (60 / 40 asymmetric graphic-novel)    */}
        {/* ================================================================ */}
        <section className="flex min-h-[100svh] w-full flex-col justify-center bg-[#08080b] px-4 py-16 sm:px-10 lg:px-14">
          <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-12 md:gap-5">
            {/* Left tall panel (7 cols) */}
            <figure className="relative overflow-hidden bg-[#0e0f15] md:col-span-7">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/month1-lesson1/screen-02a-compass.png"
                alt="Devon holds a spinning brass compass over choppy dark harbor water"
                className="h-[44vh] w-full object-cover object-center sm:h-[62vh]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#08080b]/85 to-transparent"
              />
              <figcaption className="absolute bottom-4 left-5 flex items-center gap-2 text-[12px] font-semibold tracking-[0.14em] uppercase text-[#e06c75]">
                <span className="h-2 w-2 rounded-full bg-[#e06c75]" />
                <span>Random dial</span>
              </figcaption>
            </figure>

            {/* Right tall panel (5 cols) */}
            <figure className="relative overflow-hidden bg-[#0e0f15] md:col-span-5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/month1-lesson1/screen-02b-gauge.png"
                alt="Nadia points steadily at a stone harbor tide-gauge pillar with three glowing depth marks"
                className="h-[44vh] w-full object-cover object-top sm:h-[62vh]"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-[#08080b]/85 to-transparent"
              />
              <figcaption className="absolute bottom-4 left-5 flex items-center gap-2 text-[12px] font-semibold tracking-[0.14em] uppercase text-[#e2be74]">
                <span className="h-2 w-2 rounded-full bg-[#e2be74]" />
                <span>Harbor gauge</span>
              </figcaption>
            </figure>
          </div>

          <div className="mt-8 flex w-full items-center justify-between gap-6 px-1 sm:mt-10">
            <p className="max-w-[38rem] text-[clamp(1.35rem,2.3vw,2rem)] font-medium leading-[1.32] tracking-[-0.015em] text-[#f4efe4]/92">
              Guessing from one twitchy dial fails. Every real crossing starts by reading the
              harbor&apos;s <span className="text-[#e2be74]">framework</span> before untying.
            </p>
          </div>
        </section>

        {/* ================================================================ */}
        {/* SCREEN 3 — CLOSE-UP RIGHT (62% visual left, open dark text right)*/}
        {/* ================================================================ */}
        <section className="grid min-h-[100svh] w-full grid-cols-1 items-center bg-[#08080b] lg:grid-cols-12">
          <div className="relative h-[52vh] w-full overflow-hidden lg:col-span-7 lg:h-[100svh]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/month1-lesson1/screen-03-false-ripple.png"
              alt="A false sluice hiss shoots under the shut lock gates as Devon stumbles and his skiff swings into the stone wall while Nadia steadies him"
              className="h-full w-full object-cover object-center"
            />
            {/* Seamless edge melt into the dark right column */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 hidden w-40 bg-gradient-to-l from-[#08080b] to-transparent lg:block"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#08080b] to-transparent lg:hidden"
            />
          </div>

          <div className="flex flex-col justify-center px-6 py-12 sm:px-12 lg:col-span-5 lg:px-14">
            <div className="mb-5 inline-flex items-center gap-2.5 text-[#e06c75]">
              <MarketStateIcon state="reversal" className="h-5 w-5" />
              <span className="h-[1px] w-10 bg-[#e06c75]/50" />
            </div>
            <p className="max-w-[26rem] text-[clamp(1.5rem,2.6vw,2.3rem)] font-medium leading-[1.28] tracking-[-0.02em] text-[#f4efe4]">
              A tiny hiss ripples the basin. Devon unties too early—and the{" "}
              <span className="text-[#e06c75]">mistake</span> slams his bow against the stone wall.
            </p>
          </div>
        </section>

        {/* ================================================================ */}
        {/* SCREEN 4 — TAP-A-PICTURE QUESTION (No text boxes / Zone pills)   */}
        {/* ================================================================ */}
        <section className="flex min-h-[100svh] w-full flex-col justify-center bg-[#08080b] px-4 py-20 sm:px-10 lg:px-14">
          <div className="mb-7 max-w-[36rem] px-1">
            <p className="text-[clamp(1.45rem,2.5vw,2.2rem)] font-medium leading-[1.28] tracking-[-0.02em] text-[#f4efe4]">
              The lock gates are still shut. <span className="text-[#e2be74]">Tap</span> the
              smarter move for Devon.
            </p>
          </div>

          <div className="grid w-full grid-cols-1 gap-5 md:grid-cols-2">
            {/* Picture Choice A: Wait moored */}
            <button
              type="button"
              onClick={() => handleTapPicture("wait")}
              aria-pressed={choice === "wait"}
              className={`group relative overflow-hidden text-left transition-all duration-300 focus:outline-none ${
                choice === "wait"
                  ? "ring-2 ring-[#6ea8fe]"
                  : choice === "row"
                    ? "opacity-55 hover:opacity-90"
                    : "ring-1 ring-white/10 hover:ring-[#e2be74]/60"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/month1-lesson1/screen-04a-wait.png"
                alt="Rope securely moored around a stone bollard with a steady lantern beside calm dark water"
                className="h-[36vh] w-full object-cover transition-transform duration-500 group-hover:scale-[1.02] sm:h-[48vh]"
              />
              {choice === "wait" && (
                <div className="absolute top-4 right-4 inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#6ea8fe] text-[#08080b] shadow-lg">
                  <CheckIcon className="h-5 w-5" />
                </div>
              )}
            </button>

            {/* Picture Choice B: Row furiously in choppy basin */}
            <button
              type="button"
              onClick={() => handleTapPicture("row")}
              aria-pressed={choice === "row"}
              className={`group relative overflow-hidden text-left transition-all duration-300 focus:outline-none ${
                choice === "row"
                  ? "ring-2 ring-[#e06c75]"
                  : choice === "wait"
                    ? "opacity-45 hover:opacity-80"
                    : "ring-1 ring-white/10 hover:ring-[#e2be74]/60"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/learn/month1-lesson1/screen-04b-row.png"
                alt="Oars splashing furiously in swirling choppy basin water with shut lock gates blocking exit"
                className="h-[36vh] w-full object-cover transition-transform duration-500 group-hover:scale-[1.02] sm:h-[48vh]"
              />
            </button>
          </div>

          {/* Revealed ICT Term ONLY AFTER tapping */}
          <div className="mt-7 min-h-[4.5rem] px-1">
            {choice ? (
              <div className="flex flex-wrap items-center gap-3.5">
                <MarketStateBadge state="consolidation" showTool />
                <p className="text-[16px] leading-relaxed text-[#f4efe4]/88 sm:text-[18px]">
                  {choice === "wait" ? (
                    <>
                      Right. Still water is{" "}
                      <span className="font-semibold text-[#6ea8fe]">Consolidation</span>—wait
                      until the gates reveal direction.
                    </>
                  ) : (
                    <>
                      Rowing inside shut gates burns energy. Still water is{" "}
                      <span className="font-semibold text-[#6ea8fe]">Consolidation</span>—stay
                      moored until direction shows.
                    </>
                  )}
                </p>
              </div>
            ) : (
              <p className="text-[13.5px] text-[#f4efe4]/45">
                Tap a picture above to reveal the first market state.
              </p>
            )}
          </div>
        </section>

        {/* ================================================================ */}
        {/* SCREEN 5 — WIDE PANORAMIC STRIP (21:9 cinema band + 4 icons)     */}
        {/* ================================================================ */}
        <section className="flex min-h-[100svh] w-full flex-col justify-center bg-[#08080b] py-20">
          <div className="mb-8 px-6 sm:px-14 lg:px-20">
            <p className="max-w-[40rem] text-[clamp(1.45rem,2.5vw,2.2rem)] font-medium leading-[1.3] tracking-[-0.02em] text-[#f4efe4]">
              Nothing here moves by luck. An automated engine—the{" "}
              <span className="text-[#e2be74]">Algorithm</span>—runs the lock, and every release
              leaves four clear <span className="text-[#e2be74]">clues</span>.
            </p>
          </div>

          {/* Edge-to-edge 21:9 cinema strip */}
          <div className="relative w-full overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/learn/month1-lesson1/screen-05-tower.png"
              alt="Illuminated stone harbor control tower with brass valves and gears rising above massive wooden lock gates at night"
              className="h-[44vh] min-h-[240px] max-h-[420px] w-full object-cover object-[center_18%]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-[#08080b] to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#08080b] to-transparent"
            />
          </div>

          {/* Horizontal 4-state icon grammar row */}
          <div className="mt-9 grid grid-cols-2 gap-4 px-6 sm:grid-cols-4 sm:px-14 lg:px-20">
            {STATE_ORDER.map((id) => {
              const st = MARKET_STATES[id];
              return (
                <div key={id} className="flex items-center gap-3 py-2">
                  <span
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                    style={{
                      color: st.color,
                      backgroundColor: st.tint,
                      border: `1px solid ${st.border}`,
                    }}
                  >
                    <MarketStateIcon state={id} className="h-5 w-5" colored={false} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-semibold" style={{ color: st.color }}>
                      {st.label}
                    </p>
                    <p className="truncate text-[12px] text-[#f4efe4]/55">{st.ictTool}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* ================================================================ */}
        {/* END SCREEN — VISUAL RECAP + GOLDEN "LET'S PRACTICE" BUTTON       */}
        {/* ================================================================ */}
        <section className="flex min-h-[88svh] w-full flex-col justify-center bg-[#08080b] px-6 py-20 sm:px-14 lg:px-20">
          <div className="max-w-[52rem]">
            <p className="text-[12px] font-semibold tracking-[0.16em] uppercase text-[#e2be74]">
              Visual Recap · Preview Complete (Screens 1–5)
            </p>
            <h2 className="mt-3 text-[clamp(1.9rem,3.4vw,3rem)] font-semibold leading-[1.1] tracking-[-0.03em] text-[#f4efe4]">
              Four states. Four tools. Now see it on a real chart.
            </h2>

            {/* Clean 4-state visual grammar recap (no boxed cards inside cards) */}
            <div className="mt-10 grid grid-cols-1 gap-6 border-y border-white/10 py-8 sm:grid-cols-2 lg:grid-cols-4">
              {STATE_ORDER.map((id) => {
                const st = MARKET_STATES[id];
                return (
                  <div key={id} className="flex flex-col gap-2">
                    <MarketStateIcon state={id} className="h-6 w-6" />
                    <span className="text-[15px] font-semibold" style={{ color: st.color }}>
                      {st.label}
                    </span>
                    <span className="text-[13px] text-[#f4efe4]/68">{st.ictTool}</span>
                  </div>
                );
              })}
            </div>

            <div className="mt-10 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={handleLaunchReplay}
                className="inline-flex h-13 items-center gap-3 rounded-full bg-[#e2be74] px-8 text-[16px] font-semibold text-[#0c0a06] shadow-xl shadow-[#e2be74]/15 transition-colors hover:bg-[#eed190]"
              >
                <span>Let&apos;s practice</span>
                <ArrowRightIcon className="h-4.5 w-4.5" />
              </button>
              <span className="text-[13px] text-[#f4efe4]/55">
                Opens real {M1L1_REPLAY_EXAMPLE_1.symbol} {M1L1_REPLAY_EXAMPLE_1.timeframe} candles (
                {M1L1_REPLAY_EXAMPLE_1.dateLabel}) in Replay
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
