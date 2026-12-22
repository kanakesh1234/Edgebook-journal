"use client";

import { useCallback, useEffect, useState } from "react";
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

type DeviceTarget = "mac" | "windows" | "linux" | "mobile";

const DEVICE_OPTIONS: readonly { id: DeviceTarget; label: string }[] = [
  { id: "mac", label: "Mac" },
  { id: "windows", label: "Windows" },
  { id: "linux", label: "Linux" },
  { id: "mobile", label: "Mobile" },
];

const MOBILE_GEMINI_COMMAND =
  "@Google Drive read EdgeBook-AI-Dossier.md and follow the AI Mentor Instructions inside it to audit my trading journal.";

function detectDevice(): DeviceTarget {
  if (typeof window === "undefined") return "mac";
  const nav = navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } };
  const raw = `${nav.userAgentData?.platform ?? ""} ${navigator.platform ?? ""} ${navigator.userAgent ?? ""}`.toLowerCase();
  const isMobileUa = Boolean(nav.userAgentData?.mobile) || /iphone|ipad|ipod|android|mobile/.test(raw);
  const isNarrow = window.matchMedia?.("(max-width: 767px)").matches ?? false;
  if (isMobileUa || isNarrow) return "mobile";
  if (raw.includes("win")) return "windows";
  if (raw.includes("linux")) return "linux";
  return "mac";
}

function supportsFileShare(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.canShare !== "function") return false;
  try {
    const probe = new File(["edgebook"], "EdgeBook-AI-Dossier.md", { type: "text/markdown" });
    return navigator.canShare({ files: [probe] });
  } catch {
    return false;
  }
}

function buildTerminalCommand(origin: string, query: string, device: Exclude<DeviceTarget, "mobile">): string {
  if (device === "windows") {
    const psQuery = query ? `${query}&format=ps1` : "?format=ps1";
    return `irm "${origin}/api/cli/bridge${psQuery}" | iex; cd edgebook-journal; agy`;
  }
  return `curl -fsSL "${origin}/api/cli/bridge${query}" | bash && cd edgebook-journal && agy`;
}

export function TerminalBridge({ visible, className }: TerminalBridgeProps) {
  const [device, setDevice] = useState<DeviceTarget>("mac");
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState<"prompt" | "file" | "drive" | null>(null);
  const [canShareFiles, setCanShareFiles] = useState(false);
  const [origin, setOrigin] = useState("https://edgebook.trade");
  const [syncQuery, setSyncQuery] = useState("");
  const [snapshotKey, setSnapshotKey] = useState<string | null>(null);
  const [driveConnected, setDriveConnected] = useState(false);
  const [driveSynced, setDriveSynced] = useState(false);
  const [driveFile, setDriveFile] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const plans = useApp((s) => s.plans);
  const dayLogs = useApp((s) => s.dayLogs);

  useEffect(() => {
    setDevice(detectDevice());
    setCanShareFiles(supportsFileShare());
    if (typeof window !== "undefined") setOrigin(window.location.origin);
  }, []);

  const buildPayload = useCallback(
    async (syncDrive = false) => {
      const lessons = await fetch("/api/lessons", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => (Array.isArray(d?.lessons) ? d.lessons : undefined))
        .catch(() => undefined);

      return {
        entries,
        challenges: settings.challenges ?? [],
        plans: plans ?? [],
        dayLogs: dayLogs ?? [],
        settings,
        lessons,
        syncDrive,
      };
    },
    [entries, settings, plans, dayLogs],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    let active = true;

    async function registerSync() {
      try {
        const curOrigin = window.location.origin;
        if (active) setOrigin(curOrigin);

        const payload = await buildPayload(false);
        const res = await fetch("/api/cli/bridge", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            key?: string;
            token?: string | null;
            driveConnected?: boolean;
            driveSynced?: boolean;
            driveFile?: string | null;
          };
          if (!active) return;
          const qs = new URLSearchParams();
          if (data.token) qs.set("t", data.token);
          if (data.key) qs.set("k", data.key);
          setSyncQuery(qs.toString() ? `?${qs.toString()}` : "");
          setSnapshotKey(data.key ?? null);
          setDriveConnected(Boolean(data.driveConnected));
          setDriveFile(data.driveFile ?? null);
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
  }, [buildPayload]);

  const fetchDossierMarkdown = useCallback(
    async (scope: "compact" | "full") => {
      const params = new URLSearchParams({ format: "md", scope });
      if (snapshotKey) params.set("k", snapshotKey);
      const res = await fetch(`/api/cli/bridge?${params.toString()}`, { cache: "no-store" });
      if (!res.ok) throw new Error("dossier_fetch_failed");
      return await res.text();
    },
    [snapshotKey],
  );

  const copyPrimaryCommand = async () => {
    if (busyAction) return;
    try {
      if (device === "mobile") {
        if (driveConnected) {
          await navigator.clipboard.writeText(MOBILE_GEMINI_COMMAND);
          haptic.success();
          setCopied(true);
          toast.success(
            "Copied for Mobile",
            "Paste in Gemini mobile to read EdgeBook-AI-Dossier.md from Drive.",
          );
          setTimeout(() => setCopied(false), 2200);
          return;
        }
        // Fallback when not signed in to Drive: copy compact dossier prompt directly
        setBusyAction("prompt");
        const markdown = await fetchDossierMarkdown("compact");
        await navigator.clipboard.writeText(markdown);
        haptic.success();
        setCopied(true);
        toast.success("AI dossier copied", "Paste straight into Gemini, ChatGPT, or Claude.");
        setTimeout(() => setCopied(false), 2200);
        return;
      }

      const cmd = buildTerminalCommand(origin, syncQuery, device);
      await navigator.clipboard.writeText(cmd);
      haptic.success();
      setCopied(true);
      toast.success(
        device === "windows" ? "Copied for Windows" : device === "linux" ? "Copied for Linux" : "Copied for Mac",
        device === "windows" ? "Paste in PowerShell to open in agy." : "Paste in Terminal to open in agy.",
      );
      setTimeout(() => setCopied(false), 2200);
    } catch {
      haptic.error();
      toast.error("Could not copy command");
    } finally {
      setBusyAction(null);
    }
  };

  const copyCompactPrompt = async () => {
    if (busyAction) return;
    setBusyAction("prompt");
    try {
      const markdown = await fetchDossierMarkdown("compact");
      await navigator.clipboard.writeText(markdown);
      haptic.success();
      toast.success("Full prompt copied", "Paste directly into ChatGPT, Claude, or Gemini.");
    } catch {
      haptic.error();
      toast.error("Could not copy AI prompt");
    } finally {
      setBusyAction(null);
    }
  };

  const shareOrDownloadDossier = async () => {
    if (busyAction) return;
    setBusyAction("file");
    try {
      const markdown = await fetchDossierMarkdown("full");
      const file = new File([markdown], "EdgeBook-AI-Dossier.md", { type: "text/markdown" });

      if (canShareFiles && typeof navigator.share === "function") {
        try {
          await navigator.share({
            title: "EdgeBook AI Dossier",
            text: "My EdgeBook trading journal dossier for AI review.",
            files: [file],
          });
          haptic.success();
          return;
        } catch (err) {
          if ((err as { name?: string })?.name === "AbortError") return;
        }
      }

      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = "EdgeBook-AI-Dossier.md";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      haptic.success();
      toast.success("Downloaded EdgeBook-AI-Dossier.md", "Attach it to Gemini, ChatGPT, or Claude.");
    } catch {
      haptic.error();
      toast.error("Could not export AI dossier");
    } finally {
      setBusyAction(null);
    }
  };

  const syncDriveDossier = async () => {
    if (busyAction) return;
    setBusyAction("drive");
    try {
      const payload = await buildPayload(true);
      const res = await fetch("/api/cli/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("drive_sync_failed");
      const data = (await res.json()) as { driveSynced?: boolean; driveFile?: string | null };
      if (data.driveSynced) {
        haptic.success();
        setDriveSynced(true);
        if (data.driveFile) setDriveFile(data.driveFile);
        toast.success("Synced to Google Drive", `Updated ${data.driveFile ?? "EdgeBook/EdgeBook-AI-Dossier.md"}.`);
      } else {
        haptic.error();
        toast.error("Google Drive sync unavailable", "Sign in with Google Drive to keep a live AI dossier.");
      }
    } catch {
      haptic.error();
      toast.error("Could not sync dossier to Google Drive");
    } finally {
      setBusyAction(null);
    }
  };

  const isMobile = device === "mobile";
  const badgeLabel = isMobile
    ? driveSynced
      ? "Drive synced"
      : driveConnected
        ? "Gemini"
        : "AI Chat"
    : "agy";
  const subtitle = isMobile
    ? driveConnected
      ? "Gemini · @Google Drive · Private"
      : "ChatGPT · Claude · Gemini · Private"
    : device === "windows"
      ? "PowerShell · Private"
      : "Terminal · Private";
  const capsulePrefix = isMobile ? (driveConnected ? "@Drive" : "md") : device === "windows" ? "ps1" : "sh";

  return (
    <AnimatePresence>
      {visible && (
        <motion.section
          aria-label={isMobile ? "Mobile AI Bridge" : "Terminal AI"}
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
                {isMobile ? (
                  <Sym name="sparkles" className="h-[18px] w-[18px] text-gold" strokeWidth={1.8} />
                ) : (
                  <span className="font-mono text-[13px] font-semibold tracking-tight text-gold">&gt;_</span>
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="truncate text-[14.5px] font-semibold tracking-[-0.015em] text-ink">
                    {isMobile ? "Mobile AI" : "Terminal AI"}
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-full bg-ink/[0.05] px-2 py-0.5 text-[11px] font-medium text-muted">
                    <span className={cn("h-1.5 w-1.5 rounded-full", ready || driveSynced ? "bg-profit" : "bg-gold")} />
                    <span>{badgeLabel}</span>
                  </span>
                </div>
                <p className="truncate text-[12.5px] text-muted">{subtitle}</p>
              </div>
            </div>

            {/* Right — Device segmented pill (Mac | Windows | Linux | Mobile) + masked command capsule + tactile Copy */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 sm:justify-end">
              <div
                role="tablist"
                aria-label="Device"
                className="inline-flex items-center rounded-full border border-line-soft bg-canvas/70 p-0.5"
              >
                {DEVICE_OPTIONS.map((opt) => {
                  const active = device === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        if (!active) haptic.selection();
                        setDevice(opt.id);
                        setCopied(false);
                      }}
                      className={cn(
                        "relative min-h-[36px] rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors outline-none sm:min-h-0 sm:px-2.5 sm:py-1 sm:text-[11.5px]",
                        active ? "text-ink" : "text-muted hover:text-ink",
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="tb-device-pill"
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
                    {capsulePrefix} · <span className="tracking-[0.14em] text-faint">••••••••</span>
                  </span>
                </div>

                <motion.button
                  type="button"
                  onClick={() => void copyPrimaryCommand()}
                  disabled={busyAction !== null}
                  whileTap={{ scale: 0.96 }}
                  aria-label={isMobile ? "Copy mobile AI command" : "Copy terminal command"}
                  className={cn(
                    "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[13px] font-medium transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-gold-strong/50 disabled:opacity-50 sm:h-8 sm:px-3.5 sm:text-[12.5px]",
                    copied
                      ? "bg-profit/15 text-profit"
                      : "bg-ink text-canvas hover:opacity-90",
                  )}
                >
                  <Sym name={copied ? "check" : isMobile ? "sparkles" : "link"} className="h-3.5 w-3.5" strokeWidth={2} />
                  <span>{busyAction === "prompt" && isMobile && !driveConnected ? "Copying…" : copied ? "Copied" : "Copy"}</span>
                </motion.button>
              </div>
            </div>
          </div>

          {isMobile && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line-soft/70 pt-2.5 text-[12px] text-muted">
              <p className="min-w-0 leading-relaxed">
                {driveConnected ? (
                  <>
                    Paste in Gemini mobile — reads live{" "}
                    <span className="font-mono text-[11.5px] text-ink">{driveFile ?? "EdgeBook/EdgeBook-AI-Dossier.md"}</span>{" "}
                    from Drive.
                  </>
                ) : (
                  "Paste straight into Gemini, ChatGPT, or Claude — or share the full .md dossier."
                )}
              </p>
              <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:shrink-0">
                {driveConnected && (
                  <button
                    type="button"
                    onClick={() => void copyCompactPrompt()}
                    disabled={busyAction !== null}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-50 sm:min-h-0"
                  >
                    <span>{busyAction === "prompt" ? "Copying…" : "Copy for ChatGPT/Claude"}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void shareOrDownloadDossier()}
                  disabled={busyAction !== null}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-50 sm:min-h-0"
                >
                  <Sym name="note" className="h-3 w-3" strokeWidth={1.8} />
                  <span>{busyAction === "file" ? "Preparing…" : canShareFiles ? "Share .md" : "Download .md"}</span>
                </button>
                {driveConnected && (
                  <button
                    type="button"
                    onClick={() => void syncDriveDossier()}
                    disabled={busyAction !== null}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium text-gold transition-colors hover:bg-gold/10 disabled:opacity-50 sm:min-h-0"
                  >
                    <Sym name="repeat" className={cn("h-3 w-3", busyAction === "drive" && "animate-spin")} strokeWidth={2} />
                    <span>{busyAction === "drive" ? "Syncing…" : "Sync Drive"}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}
