"use client";

import React, { useEffect, useState } from "react";
import { LESSON_M1L1_META } from "@/lib/practice/learn-m1l1";
import { getLessonProgress, loadLearnStore } from "@/lib/practice/learn-store";
import { ArrowRightIcon } from "@/components/practice/learn-icons";
import { MangoSanthaReader } from "@/components/practice/mango-santha-reader";

interface LearnTabProps {
  onProgressChanged?: () => void;
  onOpenPractice?: () => void;
}

export function LearnTab({ onProgressChanged, onOpenPractice }: LearnTabProps) {
  const [readerOpen, setReaderOpen] = useState(false);
  const [hasStarted, setHasStarted] = useState(false);

  const refreshState = () => {
    const store = loadLearnStore();
    const prog = getLessonProgress(store, LESSON_M1L1_META.id, "screen-1");
    setHasStarted(prog.visitedSceneIds.length > 0 || prog.completedIdeaIds.length > 0);
  };

  useEffect(() => {
    refreshState();
  }, []);

  return (
    <div className="w-full">
      {/* Full-window edge-to-edge cover art start screen — Mango Santha */}
      <section className="relative h-[300px] sm:h-[calc(100dvh-330px)] sm:min-h-[400px] sm:max-h-[560px] w-full overflow-hidden rounded-2xl bg-[#0b0c10]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/learn/mango-santha/p1-panel1-santha.png"
          alt="The Mango Santha: Paramanandayya and his sishyulu arriving at the Andhra village mango market"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08080b] via-[#08080b]/40 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08080b]/92 via-[#08080b]/45 to-transparent"
        />

        <div className="relative z-10 flex h-full flex-col justify-end p-6 sm:p-10 lg:p-12">
          <div className="max-w-[30rem]">
            <p className="text-[13px] font-semibold tracking-[0.12em] uppercase text-[#e2be74]">
              {LESSON_M1L1_META.monthLabel} · Lesson {LESSON_M1L1_META.lessonNumber}
            </p>
            <h2 className="mt-2.5 text-[clamp(2rem,4vw,3.35rem)] font-semibold leading-[1.06] tracking-[-0.03em] text-[#f4efe4]">
              The Mango Santha
            </h2>

            <div className="mt-5">
              <button
                type="button"
                onClick={() => setReaderOpen(true)}
                className="inline-flex h-12 items-center gap-2.5 rounded-full bg-[#dfb766] px-7 text-[15.5px] font-semibold text-[#120f09] shadow-lg shadow-black/40 transition-colors hover:bg-[#ebca80] cursor-pointer"
              >
                <span>{hasStarted ? "Continue" : "Start"}</span>
                <ArrowRightIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {readerOpen && (
        <MangoSanthaReader
          onClose={() => {
            setReaderOpen(false);
            refreshState();
            onProgressChanged?.();
          }}
          onOpenPractice={() => {
            setReaderOpen(false);
            refreshState();
            onProgressChanged?.();
            onOpenPractice?.();
          }}
        />
      )}
    </div>
  );
}
