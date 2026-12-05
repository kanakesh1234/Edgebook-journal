"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { Sym } from "./symbols";
import { SPRING } from "./journal-ui";
import { toast } from "@/components/ui/toast";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { useApp } from "@/lib/store";

interface TerminalBridgeProps {
  visible: boolean;
  className?: string;
}

type PcOs = "mac" | "windows" | "linux";

const OS_OPTIONS: readonly { id: PcOs; label: string }[] = [
  { id: "mac", label: "Mac" },
  { id: "windows", label: "Windows" },
  { id: "linux", label: "Linux" },
];

function detectPcOs(): PcOs {
  if (typeof window === "undefined") return "mac";
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const raw = `${nav.userAgentData?.platform ?? ""} ${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  if (raw.includes("win")) return "windows";
  if (raw.includes("linux") && !raw.includes("android")) return "linux";
  return "mac";
}

function buildCommand(origin: string, query: string, os: PcOs): string {
  if (os === "windows") {
    const psQuery = query ? `${query}&format=ps1` : "?format=ps1";
    return `irm "${origin}/api/cli/bridge${psQuery}" | iex; cd edgebook-journal; agy`;
  }
  return `curl -fsSL "${origin}/api/cli/bridge${query}" | bash && cd edgebook-journal && agy`;
}

export function TerminalBridge({ visible, className }: TerminalBridgeProps) {
  const [copied, setCopied] = useState(false);
  const [os, setOs] = useState<PcOs>("mac");
  const [origin, setOrigin] = useState("https://edgebook.trade");
  const [syncQuery, setSyncQuery] = useState("");
  const [ready, setReady] = useState(false);

  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const plans = useApp((s) => s.plans);
  const dayLogs = useApp((s) => s.dayLogs);

  useEffect(() => {
    setOs(detectPcOs());
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    async function registerSync() {
      try {
        const curOrigin = window.location.origin;
        if (active) setOrigin(curOrigin);

        const lessons = await fetch("/api/lessons", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => (Array.isArray(d?.lessons) ? d.lessons : undefined))
          .catch(() => undefined);

        const res = await fetch("/api/cli/bridge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entries,
            challenges: settings.challenges ?? [],
            plans: plans ?? [],
            dayLogs: dayLogs ?? [],
            settings,
            lessons,
          }),
        });

        if (res.ok) {
          const data = (await res.json()) as { key?: string; token?: string | null };
          if (!active) return;
          const qs = new URLSearchParams();
          if (data.token) qs.set("t", data.token);
          if (data.key) qs.set("k", data.key);
          setSyncQuery(qs.toString() ? `?${qs.toString()}` : "");
          setReady(true);
        }
      } catch {
        if (active) setSyncQuery("");
      }
    }

    registerSync();
    return () => {
      active = false;
    };
  }, [entries, settings, plans, dayLogs]);

  const command = buildCommand(origin, syncQuery, os);

  const copyCommand = async () => {
    try {
      await navigator.clipboard.writeText(command);
      haptic.success();
      setCopied(true);
      toast.success(
        os === "windows" ? "Copied for Windows" : os === "linux" ? "Copied for Linux" : "Copied for Mac",
        os === "windows" ? "Paste in PowerShell to open in agy." : "Paste in Terminal to open in agy.",
      );
      setTimeout(() => setCopied(false), 2200);
    } catch {
      haptic.error();
      toast.error("Could not copy command");
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.section
          aria-label="Terminal AI"
          initial={{ opacity: 0, y: 14, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.99 }}
          transition={SPRING}
          className={cn(
            "mx-auto mt-14 w-full max-w-[960px] rounded-[20px] border border-line-soft bg-surface/80 px-5 py-4 shadow-[0_8px_30px_-12px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.05)] backdrop-blur-2xl dark:shadow-[0_12px_36px_-12px_rgb(0_0_0/0.45),0_0_0_0.5px_rgb(255_255_255/0.08)]",
            className,
          )}
        >
          <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            {/* Left — quiet Apple-style title lockup */}
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] border border-line-soft bg-ink/[0.035] text-ink">
                <span className="font-mono text-[13px] font-semibold tracking-tight text-gold">&gt;_</span>
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
                    Terminal AI
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.05] px-2 py-0.5 text-[11px] font-medium text-muted">
                    <span className={cn("h-1.5 w-1.5 rounded-full", ready ? "bg-profit" : "bg-gold")} />
                    <span>agy</span>
                  </span>
                </div>
                <p className="truncate text-[12.5px] text-muted">
                  {os === "windows" ? "PowerShell · Private" : "Terminal · Private"}
                </p>
              </div>
            </div>

            {/* Right — OS segmented pill + masked command capsule + tactile Copy */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
              <div
                role="tablist"
                aria-label="Operating system"
                className="inline-flex items-center rounded-full border border-line-soft bg-canvas/70 p-0.5"
              >
                {OS_OPTIONS.map((opt) => {
                  const active = os === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (!active) haptic.selection();
                        setOs(opt.id);
                      }}
                      className={cn(
                        "relative rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors outline-none",
                        active ? "text-ink" : "text-muted hover:text-ink",
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="tb-os-pill"
                          transition={{ type: "spring", stiffness: 520, damping: 38 }}
                          className="absolute inset-0 rounded-full bg-raised shadow-[0_1px_2px_rgb(0_0_0/0.08)] ring-1 ring-black/[0.06] dark:ring-white/10"
                        />
                      )}
                      <span className="relative">{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-between gap-2 rounded-full border border-line-soft bg-canvas/70 p-1 pl-3.5">
                <div className="flex items-center gap-2 select-none">
                  <Sym name="shield" className="h-3.5 w-3.5 text-faint" strokeWidth={1.7} />
                  <span className="font-mono text-[12px] tracking-[0.04em] text-muted">
                    {os === "windows" ? "ps1" : "sh"} · <span className="tracking-[0.14em] text-faint">••••••••</span>
                  </span>
                </div>

                <motion.button
                  type="button"
                  onClick={copyCommand}
                  whileTap={{ scale: 0.96 }}
                  aria-label="Copy terminal command"
                  className={cn(
                    "inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-gold-strong/50",
                    copied
                      ? "bg-profit/15 text-profit"
                      : "bg-ink text-canvas hover:opacity-90",
                  )}
                >
                  <Sym name={copied ? "check" : "link"} className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>{copied ? "Copied" : "Copy"}</span>
                </motion.button>
              </div>
            </div>
          </div>
        </motion.section>
      )}
    </AnimatePresence>
  );
}
