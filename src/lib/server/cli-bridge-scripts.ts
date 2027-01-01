/* Pure CLI bridge workspace & script builders (bash + Windows PowerShell). */
import {
  computeAllStats,
  dailyEquityToCsv,
  lessonsToMarkdown,
  noTradeDaysToCsv,
  plansToMarkdown,
  reviewsToMarkdown,
  statsToMarkdown,
  tradesToCsv,
  tradesToMarkdown,
  type ExportLessonRecord,
} from "@/lib/export-zip";
import { generateTradesCsv } from "@/lib/backtesting/csv-export";
import type { PersistedSession } from "@/lib/backtesting/persistence";
import {
  defaultSettings,
  type Challenge,
  type JournalEntry,
  type JournalSettings,
  type NoTradeLog,
  type TradePlan,
} from "@/lib/types";

export interface ExportBundle {
  entries: JournalEntry[];
  challenges: Challenge[];
  plans: TradePlan[];
  dayLogs: NoTradeLog[];
  settings?: JournalSettings;
  lessons?: ExportLessonRecord[];
  backtestSessions?: PersistedSession[];
  storedAt?: number;
  deletedEntryIds?: Record<string, number>;
  deletedPlanIds?: Record<string, number>;
  deletedDayLogs?: Record<string, number>;
  deletedSetupIds?: Record<string, number>;
  deletedChallengeIds?: Record<string, number>;
  createdAt: number;
}

export interface WorkspaceFile {
  relPath: string;
  content: string;
  onlyIfMissing?: boolean;
  executable?: boolean;
}

function sanitizeFilename(raw: string, fallback = "file"): string {
  const cleaned = raw
    .trim()
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "");
  return cleaned.slice(0, 80) || fallback;
}

/** Merge Drive and cached snapshot without letting stale snapshots resurrect deleted items. */
export function mergeCliBundles(driveBundle: ExportBundle | null, memBundle: ExportBundle | null): ExportBundle | null {
  if (!driveBundle) return memBundle;
  if (!memBundle) return driveBundle;

  const delEntries = { ...(driveBundle.deletedEntryIds ?? {}), ...(memBundle.deletedEntryIds ?? {}) };
  const delPlans = { ...(driveBundle.deletedPlanIds ?? {}), ...(memBundle.deletedPlanIds ?? {}) };
  const delDays = { ...(driveBundle.deletedDayLogs ?? {}), ...(memBundle.deletedDayLogs ?? {}) };
  const delSetups = { ...(driveBundle.deletedSetupIds ?? {}), ...(memBundle.deletedSetupIds ?? {}) };
  const delChallenges = { ...(driveBundle.deletedChallengeIds ?? {}), ...(memBundle.deletedChallengeIds ?? {}) };

  const memIsFresher = memBundle.createdAt > (driveBundle.storedAt ?? 0) + 2_000;
  const src = memIsFresher ? memBundle : driveBundle;
  const fallback = memIsFresher ? driveBundle : memBundle;

  const notDel = (id: string, ts: number, tomb: Record<string, number>) => {
    const d = tomb[id];
    return typeof d !== "number" || ts > d;
  };

  const settingsBase = src.settings ?? fallback.settings;
  const playbook = (settingsBase?.playbook ?? []).filter((s) =>
    notDel(s.id, s.updatedAt ?? s.createdAt ?? 0, delSetups),
  );
  const challenges = (src.challenges.length || memIsFresher ? src.challenges : fallback.challenges).filter((c) =>
    notDel(c.id, c.createdAt ?? 0, delChallenges),
  );

  return {
    entries: src.entries.filter((e) => notDel(e.id, e.updatedAt ?? e.createdAt ?? 0, delEntries)),
    challenges,
    plans: src.plans.filter((p) => notDel(p.id, p.updatedAt ?? p.createdAt ?? 0, delPlans)),
    dayLogs: src.dayLogs.filter((d) => notDel(d.date, d.createdAt ?? 0, delDays)),
    settings: settingsBase ? { ...settingsBase, playbook, challenges } : undefined,
    lessons: driveBundle.lessons?.length ? driveBundle.lessons : memBundle.lessons,
    backtestSessions: (driveBundle.backtestSessions ?? memBundle.backtestSessions ?? []).filter(
      (s) => !s?.config?.journalReplay && !s?.config?.replayTrade,
    ),
    createdAt: Date.now(),
  };
}

function buildViewJs(isWindows: boolean): string {
  const syncBody = isWindows
    ? `spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(DIR, "sync.ps1")], { stdio: "inherit" })`
    : `execFileSync(path.join(DIR, "sync.sh"), { stdio: "inherit" })`;
  const syncLabel = isWindows ? ".\\\\sync.ps1" : "./sync.sh";
  const viewLabel = isWindows ? ".\\\\view.cmd" : "./view.sh";

  return `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const readline = require("readline");
const { execFileSync, spawnSync } = require("child_process");

const DIR = __dirname;
const C = {
  reset: "\\x1b[0m",
  bold: "\\x1b[1m",
  dim: "\\x1b[2m",
  gold: "\\x1b[38;2;234;179;8m",
  goldSoft: "\\x1b[38;2;250;204;21m",
  emerald: "\\x1b[38;2;52;211;153m",
  rose: "\\x1b[38;2;251;113;133m",
  cyan: "\\x1b[38;2;56;189;248m",
  violet: "\\x1b[38;2;167;139;250m",
  slate: "\\x1b[38;2;148;163;184m",
  white: "\\x1b[38;2;248;250;252m",
  line: "\\x1b[38;2;71;85;105m",
};

const stripAnsi = (s) => s.replace(/\\x1b\\[[0-9;]*m/g, "");
const pad = (s, n) => s + " ".repeat(Math.max(0, n - stripAnsi(s).length));
const rule = (ch = "─", w = 74) => \`\${C.line}\${ch.repeat(w)}\${C.reset}\`;
const readJson = (rel, fb = null) => {
  try { return JSON.parse(fs.readFileSync(path.join(DIR, rel), "utf8")); } catch { return fb; }
};

function hasGlow() {
  try {
    const cmd = process.platform === "win32" ? "where" : "which";
    const r = spawnSync(cmd, ["glow"], { stdio: "ignore" });
    return r.status === 0;
  } catch { return false; }
}

function sparkline(values) {
  if (!values || values.length === 0) return C.slate + "—" + C.reset;
  const ticks = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  return values.slice(-20).map((v) => {
    const idx = Math.min(7, Math.max(0, Math.floor(((v - min) / span) * 7)));
    const col = v >= 0 ? C.emerald : C.rose;
    return col + ticks[idx] + C.reset;
  }).join("");
}

function renderMarkdown(md) {
  const lines = md.replace(/\\r\\n/g, "\\n").split("\\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^#{1}\\s+/.test(line)) {
      const title = line.replace(/^#\\s+/, "").trim();
      console.log(\`\\n\${C.gold}\${C.bold}━━━ 📊 \${title.toUpperCase()} ━━━\${C.reset}\`);
    } else if (/^#{2,3}\\s+/.test(line)) {
      const title = line.replace(/^#{2,3}\\s+/, "").trim();
      console.log(\`\\n\${C.goldSoft}\${C.bold}▸ \${title}\${C.reset}\`);
    } else if (/^\\s*[-*]{3,}\\s*$/.test(line)) {
      console.log(rule("─", 72));
    } else if (/^\\s*\\|/.test(line)) {
      const tbl = [];
      while (i < lines.length && /^\\s*\\|/.test(lines[i])) {
        tbl.push(lines[i]);
        i++;
      }
      i--;
      const rows = tbl
        .filter((r) => !/^\\s*\\|[\\s:|-]+\\|\\s*$/.test(r))
        .map((r) => r.trim().replace(/^\\||\\|$/g, "").split("|").map((c) => c.trim()));
      if (rows.length > 0) {
        const widths = rows[0].map((_, col) => Math.max(...rows.map((r) => (r[col] || "").length)));
        const wTotal = widths.reduce((a, b) => a + b + 3, 1);
        console.log(rule("─", wTotal));
        rows.forEach((r, rIdx) => {
          const formatted = r.map((cell, cIdx) => {
            const raw = pad(cell, widths[cIdx]);
            if (rIdx === 0) return \`\${C.gold}\${C.bold}\${raw}\${C.reset}\`;
            if (/^\\+|🟢|✓|win|pass|a\\+/i.test(cell)) return \`\${C.emerald}\${raw}\${C.reset}\`;
            if (/^-\\$|^-\\d|🔴|✕|loss|fail|fomo/i.test(cell)) return \`\${C.rose}\${raw}\${C.reset}\`;
            if (/🟡|⚠️|caution|be/i.test(cell)) return \`\${C.goldSoft}\${raw}\${C.reset}\`;
            return \`\${C.white}\${raw}\${C.reset}\`;
          });
          console.log(\`\${C.line}│\${C.reset} \${formatted.join(\` \${C.line}│\${C.reset} \`)} \${C.line}│\${C.reset}\`);
          if (rIdx === 0) console.log(rule("─", wTotal + 2));
        });
        console.log(rule("─", wTotal + 2));
      }
    } else {
      let out = line
        .replace(/\\*\\*([^*]+)\\*\\*/g, \`\${C.white}\${C.bold}$1\${C.reset}\`)
        .replace(/\\\`([^\\\`]+)\\\`/g, \`\${C.cyan}$1\${C.reset}\`)
        .replace(/✓/g, \`\${C.emerald}✓\${C.reset}\`)
        .replace(/✕/g, \`\${C.rose}✕\${C.reset}\`)
        .replace(/^\\s*[-*]\\s+/, \`  \${C.gold}●\${C.reset} \`)
        .replace(/^\\s*(\\d+\\.)\\s+/, \`  \${C.gold}$1\${C.reset} \`);
      console.log(out);
    }
  }
}

function showMarkdownFile(relPath) {
  const full = path.join(DIR, relPath);
  if (!fs.existsSync(full)) {
    console.log(\`  \${C.rose}✕ Not found:\${C.reset} \${relPath}\`);
    return;
  }
  if (hasGlow() && process.stdout.isTTY && process.env.EDGEBOOK_NO_GLOW !== "1") {
    spawnSync("glow", ["-s", "dark", "-w", "88", full], { stdio: "inherit" });
    return;
  }
  renderMarkdown(fs.readFileSync(full, "utf8"));
}

function showHeader() {
  const summary = readJson("stats/summary.json", {});
  const trades = readJson("trades/trades.json", []);
  const overall = summary?.overall || {};
  const net = typeof overall.net === "number" ? overall.net : 0;
  const wr = typeof overall.winRate === "number" ? \`\${overall.winRate.toFixed(1)}%\` : "—";
  const pf = typeof overall.profitFactor === "number" ? overall.profitFactor.toFixed(2) : "—";
  const avgR = typeof overall.avgR === "number" ? \`\${overall.avgR > 0 ? "+" : ""}\${overall.avgR.toFixed(2)}R\` : "—";
  const netColor = net >= 0 ? C.emerald : C.rose;
  const netStr = (net >= 0 ? "+$" : "-$") + Math.abs(net).toFixed(2);

  const sorted = [...trades].sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0));
  let cum = 0;
  const eq = sorted.map((t) => (cum += Number(t.pnl || 0)));
  const form = sorted.slice(-8).map((t) => (t.pnl > 0 ? "🟢" : t.pnl < 0 ? "🔴" : "🟡")).join("");

  console.log("");
  console.log(\`\${C.line}┏━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\${C.reset}\`);
  console.log(\`\${C.line}┃\${C.reset} ⚡ \${C.gold}\${C.bold}EDGEBOOK\${C.reset}  \${C.slate}·  INSTITUTIONAL TERMINAL DOSSIER\${C.reset}            \${C.emerald}● SYNCED\${C.reset}\`);
  console.log(\`\${C.line}┠────────────────────────────────────────────────────────────────────────\${C.reset}\`);
  console.log(
    \`\${C.line}┃\${C.reset} 💰 \${C.slate}Net:\${C.reset} \${netColor}\${C.bold}\${netStr}\${C.reset}   \` +
    \`🎯 \${C.slate}Win:\${C.reset} \${C.white}\${C.bold}\${wr}\${C.reset}   \` +
    \`⚖️ \${C.slate}PF:\${C.reset} \${C.white}\${C.bold}\${pf}\${C.reset}   \` +
    \`📐 \${C.slate}Avg R:\${C.reset} \${C.goldSoft}\${C.bold}\${avgR}\${C.reset}   \` +
    \`📊 \${C.slate}Trades:\${C.reset} \${C.white}\${C.bold}\${overall.count ?? trades.length}\${C.reset}\`
  );
  console.log(\`\${C.line}┃\${C.reset} 📈 \${C.slate}Curve:\${C.reset} \${sparkline(eq)}   🔥 \${C.slate}Form:\${C.reset} \${form || "—"}\`);
  console.log(\`\${C.line}┗━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\${C.reset}\`);
}

function showLastTrade() {
  const trades = readJson("trades/trades.json", []);
  const challenges = readJson("playbooks/challenges.json", []);
  if (!trades.length) {
    console.log(\`\\n  \${C.goldSoft}🟡 No trades recorded yet.\${C.reset}\\n\`);
    return;
  }
  const sorted = [...trades].sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.createdAt || 0) - (b.createdAt || 0));
  const t = sorted[sorted.length - 1];
  const ch = challenges.find((c) => c.id === t.challengeId)?.name || t.challengeId || "Default";
  const pnl = Number(t.pnl || 0);
  const pnlColor = pnl > 0 ? C.emerald : pnl < 0 ? C.rose : C.goldSoft;
  const badge = pnl > 0 ? "🟢 WIN" : pnl < 0 ? "🔴 LOSS" : "🟡 BE";
  const dir = t.direction === "long" ? \`\${C.emerald}▲ LONG\${C.reset}\` : t.direction === "short" ? \`\${C.rose}▼ SHORT\${C.reset}\` : "—";
  const pnlStr = (pnl >= 0 ? "+$" : "-$") + Math.abs(pnl).toFixed(2);
  const rrStr = t.rr != null ? \`\${t.rr > 0 ? "+" : ""}\${t.rr}R\` : "—";

  console.log(\`\\n\${C.gold}\${C.bold}━━━ ⚡ LAST EXECUTED TRADE \${badge} \${C.gold}\${C.bold}━━━\${C.reset}\`);
  console.log(\`  \${C.slate}Date:\${C.reset}       \${C.white}\${C.bold}\${t.date}\${C.reset}  (\${t.entryTime || "—"} → \${t.exitTime || "—"})\`);
  console.log(\`  \${C.slate}Instrument:\${C.reset} \${C.white}\${C.bold}\${t.instrument || "—"}\${C.reset}  \${dir}  ·  \${C.cyan}Setup:\${C.reset} \${t.setup || "—"}\`);
  console.log(\`  \${C.slate}Challenge:\${C.reset}  \${C.goldSoft}\${ch}\${C.reset}\`);
  console.log(\`  \${C.slate}Outcome:\${C.reset}    \${pnlColor}\${C.bold}\${pnlStr}\${C.reset}  (\${C.goldSoft}\${rrStr}\${C.reset})\`);
  const emoB = t.review?.psychology?.emotionBefore;
  const emoA = t.review?.psychology?.emotionAfter;
  if (emoB || emoA) console.log(\`  \${C.slate}Mindset:\${C.reset}    \${C.violet}\${emoB || "—"} → \${emoA || "—"}\${C.reset}\`);
  const verdict = t.review?.outcome?.processVerdict;
  if (verdict) console.log(\`  \${C.slate}Verdict:\${C.reset}    \${verdict.includes("fail") ? C.rose + "✕ " : C.emerald + "✓ "}\${verdict}\${C.reset}\`);
  if (t.notes) console.log(\`  \${C.slate}Notes:\${C.reset}      \${C.white}\${t.notes.trim().slice(0, 180)}\${C.reset}\`);
  console.log("");
}

function getReports() {
  const reportsDir = path.join(DIR, "reports");
  return fs.existsSync(reportsDir)
    ? fs.readdirSync(reportsDir).filter((f) => f.endsWith(".md") && f !== "README.md").sort().reverse()
    : [];
}

function handleCommand(arg) {
  const reports = getReports();
  if (arg === "last" || arg === "1") showLastTrade();
  else if (arg === "stats" || arg === "2") showMarkdownFile("stats/stats-summary.md");
  else if (arg === "reports" || arg === "3") {
    if (reports.length) showMarkdownFile(path.join("reports", reports[0]));
    else console.log(\`\\n  \${C.goldSoft}🟡 No audit reports saved yet. Ask agy to audit your session!\${C.reset}\\n\`);
  } else if (arg === "plan" || arg === "4") showMarkdownFile("mentor/ACTION_PLAN.md");
  else if (arg === "psych" || arg === "5") showMarkdownFile("mentor/PSYCHOLOGY_LOG.md");
  else if (arg === "risk" || arg === "6") showMarkdownFile("mentor/RISK_DOSSIER.md");
  else if (arg === "plans" || arg === "7") showMarkdownFile("playbooks/plans.md");
  else if (arg === "sync" || arg === "8") ${syncBody};
  else if (arg && reports.some((f) => f.toLowerCase().includes(arg))) {
    showMarkdownFile(path.join("reports", reports.find((f) => f.toLowerCase().includes(arg))));
  } else {
    if (reports.length) showMarkdownFile(path.join("reports", reports[0]));
    else showLastTrade();
  }
}

const arg = (process.argv[2] || "").trim().toLowerCase();
showHeader();

if (arg || !process.stdin.isTTY) {
  handleCommand(arg);
} else {
  const reports = getReports();
  console.log(\`\\n  \${C.gold}\${C.bold}Select a View:\${C.reset}\`);
  console.log(\`    \${C.goldSoft}[1]\${C.reset} ⚡ Last Trade Spotlight       \${C.goldSoft}[5]\${C.reset} 🧠 Psychology Log\`);
  console.log(\`    \${C.goldSoft}[2]\${C.reset} 📊 Full Stats & Breakdown     \${C.goldSoft}[6]\${C.reset} 🛡️ Risk Management Dossier\`);
  console.log(\`    \${C.goldSoft}[3]\${C.reset} 📑 Latest Audit Report (\${reports.length})    \${C.goldSoft}[7]\${C.reset} 📝 Pre-Trade Plans\`);
  console.log(\`    \${C.goldSoft}[4]\${C.reset} 🎯 Active Action Plan         \${C.goldSoft}[8]\${C.reset} 🔄 Live Re-Sync (\${syncLabel})\`);
  console.log(\`    \${C.slate}[q]\${C.reset} Quit   \${C.dim}(Run \${viewLabel} anytime)\${C.reset}\\n\`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = () => {
    rl.question(\`  \${C.gold}edgebook › \${C.reset}\`, (ans) => {
      const cmd = (ans || "").trim().toLowerCase();
      if (!cmd || cmd === "q" || cmd === "quit" || cmd === "exit") {
        rl.close();
        console.log("");
        return;
      }
      handleCommand(cmd);
      ask();
    });
  };
  ask();
}
`;
}

function buildWorkspaceData(origin: string, bundle: ExportBundle | null, syncQuery: string, isWindows: boolean) {
  const entries = bundle?.entries ?? [];
  const challenges = bundle?.challenges ?? [];
  const plans = bundle?.plans ?? [];
  const dayLogs = bundle?.dayLogs ?? [];
  const settings: JournalSettings = { ...defaultSettings(), ...(bundle?.settings ?? {}), challenges };
  const lessons = bundle?.lessons ?? [];
  const backtests = (bundle?.backtestSessions ?? []).filter((s) => !s?.config?.journalReplay && !s?.config?.replayTrade);
  const currency = settings.currency ?? "USD";

  const csvContent = tradesToCsv(entries, plans, challenges);
  const fullTranscript = tradesToMarkdown(entries, plans, challenges, new Map(), currency);
  const plansMarkdown = plansToMarkdown(plans, challenges);
  const reviewsMarkdown = reviewsToMarkdown(settings);
  const allStats = computeAllStats(entries, settings, dayLogs, plans);
  const statsMd = statsToMarkdown(allStats, settings);
  const equityCsv = dailyEquityToCsv(allStats.overall);
  const noTradeCsv = noTradeDaysToCsv(dayLogs);
  const noTradeMd = dayLogs.length
    ? [
        "# No-Trade & Discipline Day Logs",
        "",
        ...[...dayLogs]
          .sort((a, b) => b.date.localeCompare(a.date))
          .map((l) => `- **${l.date}**: ${l.reason || "No trades taken"}`),
      ].join("\n")
    : "# No-Trade Day Logs\n\nNo no-trade days logged yet.\n";
  const lessonsMd = lessonsToMarkdown(lessons);

  const traderName = settings.traderName || settings.fullName || "Trader";
  const primaryChallenge = challenges.find((c) => c.id === settings.primaryChallengeId) || challenges[0];

  const profileContent = `# Trader Profile: ${traderName}

- **Name**: ${traderName}
- **Account Currency**: ${currency}
- **Primary Challenge**: ${primaryChallenge?.name || "None designated"}
- **Total Trades Recorded**: ${entries.length}
- **Plans Recorded**: ${plans.length}
- **Lessons Exported**: ${lessons.length}
- **Trading Style**: Institutional Order Flow & ICT Methodology (IPDA, Killzones, FVGs)

## Active Objectives
- Target: ${primaryChallenge?.targetBalance ?? settings.targetEquity ?? "Consistent Process Execution"}
- Max Drawdown Limit: ${primaryChallenge?.maxDrawdown ?? settings.maxDrawdown ?? "Strict 1% per trade"}
`;

  const psychologyContent = `# Psychology & Behavioral Log

*This file tracks emotional triggers, recurring biases, and discipline breakthroughs across all trading sessions.*

## Observed Patterns & Watch Items
- Inspect \`trades/trades-full-transcript.md\` for per-trade "Emotion Before", "Emotion After", and "Conviction vs Urgency".
- Inspect \`stats/stats-summary.md\` for mistake cost breakdowns and discipline scores.
`;

  const riskContent = `# Risk Management Dossier

## Hard Rules
1. **Risk Per Trade**: Maximum 1% of account equity per idea.
2. **Daily Loss Limit**: Hard stop for the day after 2 consecutive losses or reaching the daily loss limit.
3. **Invalidation**: Invalidation price is non-negotiable. Moving stop losses wider is strictly forbidden.
4. **Killzone Hours**: Entries strictly during London (02:00–05:00 EST), NY AM (08:30–11:00 EST), or Silver Bullet.
`;

  const actionPlanContent = `# Active Training Action Plan

## Current Focus
1. **Patience for Liquidity Sweeps**: Ensure BSL or SSL is definitively swept before looking for market structure shifts.
2. **Displacement Confirmation**: Require energetic candle bodies leaving clean Fair Value Gaps (FVGs) rather than entering on weak wicks.
3. **Pre-Trade Planning**: Every trade MUST have a recorded plan in \`playbooks/plans.md\` with a defined Draw on Liquidity.
`;

  const lightLessons = lessons.map((l) => ({
    ...l,
    html: l.html && l.html.length > 20_000 ? `${l.html.slice(0, 20_000)}…` : l.html,
  }));

  const syncCmdHint = isWindows ? ".\\\\sync.ps1" : "./sync.sh";
  const viewCmdHint = isWindows ? ".\\\\view.cmd" : "./view.sh";

  const geminiMd = `# EdgeBook Institutional Trading Workspace (Gemini Pro & agy)

You are the trader's elite algorithmic trading mentor, adopting the institutional analysis methodology of Michael J. Huddleston (The Inner Circle Trader - ICT) and quantitative risk principles.

## 🎨 RESPONSE & FORMATTING STANDARD (CRITICAL — FOLLOW ON EVERY REPLY)
1. **ZERO SOURCE LEAKS (UNLESS EXPLICITLY ASKED)**:
   - **NEVER** mention file paths (\`trades/trades.csv\`, \`stats/stats-summary.md\`, \`mentor/PSYCHOLOGY_LOG.md\`), line numbers (\`:705-755\`), or internal database IDs (\`e_mwkt...\`, \`pl-mwkt...\`) in your visible response.
   - **NEVER** announce internal file writes (do NOT write *"Logged to mentor/PSYCHOLOGY_LOG.md"* or *"see stats/..."*). Update \`mentor/\` and \`reports/\` silently in the background.
   - Speak naturally as a seasoned institutional trading mentor who already knows the trader's tape, rules, and psychology—only reveal file/data sources if the trader explicitly asks *"where did you get that?"* or *"show me the source"*.
2. **PREMIUM INSTITUTIONAL TERMINAL FORMATTING (COLORFUL SYMBOLS & EMOJIS)**:
   - Use **color-coded status emojis and crisp Unicode symbols** on every reply so visual hierarchy pops in the terminal:
     - Status & P&L: \`🟢\` (Win / Pass / Discount / Clean), \`🔴\` (Loss / Rule Break / Premium Mistake / FOMO), \`🟡\` (Breakeven / Caution / Partial)
     - Direction & Checks: \`▲\` Long, \`▼\` Short, \`✓\` Confirmed, \`✕\` Missed/Failed, \`▸\` Section lead, \`●\` Bullet
     - Domain Icons: \`⚡\` Killzone/Momentum, \`📊\` Metrics/Scorecard, \`🧠\` Psychology, \`🛡️\` Risk/Stop, \`⏱️\` Hold Time, \`🎯\` Protocol
   - **NEVER** print raw ANSI escape codes (like \`\\x1b[32m\`) in your chat text—Antigravity CLI renders Markdown + emojis natively.
   - Open substantive reviews with a crisp header: \`━━━ 📊 <TITLE> ━━━\`.
   - Use **aligned Markdown tables** for all numeric breakdowns (trade summaries, wins vs. losses, hold times, session splits, checklist pass/fail) with emoji status badges so metrics scan like a Bloomberg terminal.
   - Keep quick factual answers (e.g., *"what was my last trade"*) razor-sharp: a clean scorecard table + 3–4 tight bullet insights on execution, checklist, and mindset—no raw IDs or file citations.
   - Close deep audits with a dedicated \`━━━ 🎯 NEXT-SESSION PROTOCOL ━━━\` section listing 2–3 non-negotiable rules for the next trading day.
   - Format every saved audit report in \`reports/YYYY-MM-DD-<topic>.md\` with the same executive dossier layout + emojis so \`${viewCmdHint}\` renders it in full 24-bit TrueColor.

## 🛑 STRICT WORKSPACE BOUNDARY (DO NOT SCAN OUTSIDE THIS DIRECTORY)
- ALL historical and recent trading data is ALREADY synced inside this folder:
  - \`trades/trades.csv\` & \`trades/trades.json\`: Every trade recorded (Date, Instrument, Direction, P&L, R:R, Challenge, Setup, Mistake tags).
  - \`trades/trades-full-transcript.md\`: Complete word-for-word transcript with EVERY question & answer: why entered, emotions before/after, conviction vs urgency, pre-trade & execution checklists, reflections, and autopsy notes.
  - \`playbooks/plans.md\` & \`playbooks/plans.json\`: Pre-trade plans (thesis, draw on liquidity, invalidation, pre-trade emotions, rules).
  - \`playbooks/challenges.json\`: All prop firm challenges (targets, starting balance, max drawdown, status).
  - \`playbooks/setups.json\` & \`playbooks/rules.json\`: Trader's custom playbook setups and hard daily limits.
  - \`stats/stats-summary.md\` & \`stats/summary.json\`: Pre-computed win rate, expectancy, profit factor, hold times, session analytics, rule adherence, and mistake cost breakdown.
  - \`journals/weekly-reviews.md\` & \`journals/no-trade-days.md\`: Weekly/monthly autopsies, daily grades, commitments, and discipline logs.
  - \`lessons/lessons-readable.md\`: Trading lessons and notes linked to trades.
  - \`backtesting/\`: Historical replay backtest sessions and trades.
  - \`mentor/\`: Living memory dossier (\`TRADER_PROFILE.md\`, \`PSYCHOLOGY_LOG.md\`, \`RISK_DOSSIER.md\`, \`ACTION_PLAN.md\`, \`ai-brain.json\`).
- **NEVER** run commands searching the user's home directory (\`/Users/...\`, \`~\`, \`C:\\Users\\...\`, \`/tmp\`, etc.). Stay strictly inside this directory.
- To pull newly added trades from the website later, run \`${syncCmdHint}\` if the trader asks to refresh.

## Living Memory Directives (Silent Background Updates)
- Silently maintain the living markdown dossier in \`mentor/\` as you converse:
  - Record emotional realizations, triggers, FOMO, or breakthroughs in \`mentor/PSYCHOLOGY_LOG.md\`.
  - Update challenge limits or risk rules in \`mentor/RISK_DOSSIER.md\`.
  - Update \`mentor/ACTION_PLAN.md\` with actionable homework after every review.
  - Save full session audits in \`reports/YYYY-MM-DD-<topic>.md\`.

## Institutional Analysis Framework (ICT Directives)
1. **IPDA & Liquidity Delivery**: Evaluate whether trades targeted clear Buy-Side / Sell-Side Liquidity or chased mid-range price.
2. **Time & Price (Killzones)**: Verify London (02:00–05:00 EST), NY AM (08:30–11:00 EST), Silver Bullet (10:00–11:00 EST), and NY PM (13:30–16:00 EST).
3. **PD Arrays (Premium vs. Discount)**: Longs must originate in Discount (<50%); shorts in Premium (>50%).
4. **Displacement & MSS**: Confirm energetic displacement leaving clean FVGs rather than retail chop.
5. **Psychology & Discipline Audit**: Cross-reference pre-trade plans, full trade transcripts, and computed stats internally to expose hidden emotional leaks.`;

  const files: WorkspaceFile[] = [
    { relPath: "trades/trades.csv", content: csvContent },
    { relPath: "trades/trades.json", content: JSON.stringify(entries, null, 2) },
    { relPath: "trades/trades-full-transcript.md", content: fullTranscript },
    { relPath: "playbooks/plans.md", content: plansMarkdown },
    { relPath: "playbooks/plans.json", content: JSON.stringify(plans, null, 2) },
    { relPath: "playbooks/challenges.json", content: JSON.stringify(challenges, null, 2) },
    { relPath: "playbooks/setups.json", content: JSON.stringify(settings.playbook ?? [], null, 2) },
    { relPath: "playbooks/rules.json", content: JSON.stringify({ rules: settings.rules ?? null, dayLimits: settings.dayLimits ?? {} }, null, 2) },
    { relPath: "journals/weekly-reviews.md", content: reviewsMarkdown },
    { relPath: "journals/reviews.json", content: JSON.stringify({ reviews: settings.reviews ?? { weekly: {}, monthly: {} }, weeklyReviews: settings.weeklyReviews ?? {} }, null, 2) },
    { relPath: "journals/no-trade-days.csv", content: noTradeCsv },
    { relPath: "journals/no-trade-days.md", content: noTradeMd },
    { relPath: "stats/stats-summary.md", content: statsMd },
    { relPath: "stats/summary.json", content: JSON.stringify(allStats, null, 2) },
    { relPath: "stats/daily-equity.csv", content: equityCsv },
    { relPath: "lessons/lessons-readable.md", content: lessonsMd },
    { relPath: "lessons/lessons.json", content: JSON.stringify(lightLessons, null, 2) },
    { relPath: "backtesting/sessions.json", content: JSON.stringify(backtests, null, 2) },
    ...backtests
      .filter((s) => Array.isArray(s.trades) && s.trades.length > 0)
      .map((s, idx) => ({
        relPath: `backtesting/${sanitizeFilename(`${s.config?.sessionName || "session"}_${s.id}`, `session_${idx}`)}-trades.csv`,
        content: generateTradesCsv(s.trades, s.config),
      })),
    { relPath: "mentor/ai-brain.json", content: JSON.stringify(settings.aiBrain ?? null, null, 2) },
    { relPath: "mentor/TRADER_PROFILE.md", content: profileContent, onlyIfMissing: true },
    { relPath: "mentor/PSYCHOLOGY_LOG.md", content: psychologyContent, onlyIfMissing: true },
    { relPath: "mentor/RISK_DOSSIER.md", content: riskContent, onlyIfMissing: true },
    { relPath: "mentor/ACTION_PLAN.md", content: actionPlanContent, onlyIfMissing: true },
    {
      relPath: "playbooks/ict-rules.md",
      content: `# Institutional Trading Rules & Playbook\n\n1. **Draw on Liquidity**: Identify the Higher Time Frame (HTF) Draw on Liquidity (BSL or SSL) before opening any lower time frame position.\n2. **Session Alignment**: Only take entries during London, NY AM, or Silver Bullet killzones.\n3. **Sponsorship**: Look for energetic displacement leaving an FVG following a liquidity sweep.\n4. **Risk Limit**: Maximum 1% risk per trade. Invalidation point is non-negotiable.\n`,
      onlyIfMissing: true,
    },
    {
      relPath: "reports/README.md",
      content: `# Analysis & Audit Reports\n\nAudits and reviews generated by \`agy\` are persisted in this directory.\nWhen running subsequent sessions, \`agy\` inspects these reports to ensure compounding progress and discipline.\n`,
      onlyIfMissing: true,
    },
    { relPath: "GEMINI.md", content: geminiMd },
  ];

  const syncUrl = `${origin}/api/cli/bridge${syncQuery}`;
  return {
    files,
    syncUrl,
    counts: {
      entries: entries.length,
      plans: plans.length,
      challenges: challenges.length,
      lessons: lessons.length,
    },
  };
}

/** Emits a safe bash heredoc block that preserves verbatim text and handles CRLF/trailing newlines. */
function writeBashHeredoc(targetPath: string, tag: string, content: string, onlyIfMissing = false): string {
  const normalized = content.replace(/\r\n/g, "\n").replaceAll(tag, "");
  const body = normalized.endsWith("\n") ? normalized : `${normalized}\n`;
  const writeCmd = `cat << '${tag}' > "${targetPath}"\n${body}${tag}`;
  return onlyIfMissing ? `if [ ! -f "${targetPath}" ]; then\n${writeCmd}\nfi` : writeCmd;
}

export function generateBashScript(origin: string, bundle: ExportBundle | null, syncQuery: string): string {
  const { files, syncUrl, counts } = buildWorkspaceData(origin, bundle, syncQuery, false);
  const syncScript = `#!/usr/bin/env bash\nset -e\nDIR="$(cd "$(dirname "$0")" && pwd)"\necho "🔄 [EdgeBook] Refreshing live trades, plans, stats, and lessons from Drive..."\ncurl -fsSL "${syncUrl}" | bash -s -- "$DIR"\n`;
  const viewScript = buildViewJs(false);

  const fileBlocks = files
    .map((f, i) => writeBashHeredoc(`$DIR/${f.relPath}`, `__EB_F_${i}__`, f.content, f.onlyIfMissing))
    .join("\n");

  return `#!/usr/bin/env bash
# ==============================================================================
# EdgeBook Terminal AI Bridge for Google Gemini Pro & agy
# Complete Historical + Live Data Sync & ICT Mentorship Engine
# ==============================================================================
set -e

DIR="\${1:-edgebook-journal}"

echo "⚡ [EdgeBook] Syncing complete trading archive into \$DIR..."
mkdir -p "\$DIR/trades" "\$DIR/journals" "\$DIR/playbooks" "\$DIR/stats" "\$DIR/lessons" "\$DIR/backtesting" "\$DIR/reports" "\$DIR/mentor"

${fileBlocks}

${writeBashHeredoc("$DIR/sync.sh", "__EB_SYNC_SH__", syncScript)}
chmod +x "\$DIR/sync.sh"

${writeBashHeredoc("$DIR/view.sh", "__EB_VIEW_SH__", viewScript)}
chmod +x "\$DIR/view.sh"

printf "\\n\\033[38;2;71;85;105m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\\033[0m\\n"
printf "  \\033[1;38;2;234;179;8mEDGEBOOK\\033[0m  \\033[38;2;148;163;184m·  INSTITUTIONAL TERMINAL DOSSIER READY\\033[0m\\n"
printf "\\033[38;2;71;85;105m────────────────────────────────────────────────────────────────────────\\033[0m\\n"
printf "  \\033[38;2;52;211;153m✓\\033[0m Synced \\033[1m${counts.entries}\\033[0m trades · \\033[1m${counts.plans}\\033[0m plans · \\033[1m${counts.challenges}\\033[0m challenges · \\033[1m${counts.lessons}\\033[0m lessons\\n"
printf "\\n"
printf "  \\033[38;2;250;204;21m▸ agy\\033[0m          Launch your private ICT mentor (Gemini Pro)\\n"
printf "  \\033[38;2;250;204;21m▸ ./view.sh\\033[0m    View styled stats, action plan & saved reports\\n"
printf "  \\033[38;2;250;204;21m▸ ./sync.sh\\033[0m    Pull newly logged trades anytime\\n"
printf "\\033[38;2;71;85;105m━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\\033[0m\\n\\n"
`;
}

/** Emits a safe PowerShell single-quoted here-string (@' ... '@) with zero variable expansion. */
function psHereString(content: string): string {
  const safe = content.replace(/\r\n/g, "\n").replace(/^'@/gm, "' @");
  const body = safe.endsWith("\n") ? safe : `${safe}\n`;
  return `@'\n${body}'@`;
}

export function generatePowerShellScript(origin: string, bundle: ExportBundle | null, syncQuery: string): string {
  const { files, syncUrl, counts } = buildWorkspaceData(origin, bundle, syncQuery, true);
  const psSyncUrl = syncUrl.includes("?") ? `${syncUrl}&format=ps1` : `${syncUrl}?format=ps1`;
  const syncPs1 = `$ErrorActionPreference = 'Stop'\n$EDGEBOOK_DIR = $PSScriptRoot\nWrite-Host "[EdgeBook] Refreshing archive..." -ForegroundColor Cyan\nirm "${psSyncUrl}" | iex\n`;
  const viewJs = buildViewJs(true);
  const viewCmd = `@echo off\r\nnode "%~dp0view.js" %*\r\n`;

  const allFiles: WorkspaceFile[] = [
    ...files,
    { relPath: "sync.ps1", content: syncPs1 },
    { relPath: "view.js", content: viewJs },
    { relPath: "view.cmd", content: viewCmd },
  ];

  const writeBlocks = allFiles
    .map((f) => {
      const winPath = f.relPath.replace(/\//g, "\\");
      const flag = f.onlyIfMissing ? "$true" : "$false";
      return `Write-EbFile "${winPath}" ${psHereString(f.content)} ${flag}`;
    })
    .join("\n");

  return `# EdgeBook Terminal AI Bridge for Windows PowerShell & agy
$ErrorActionPreference = 'Stop'

$Dir = if ($EDGEBOOK_DIR) { $EDGEBOOK_DIR } else { "edgebook-journal" }
$BaseDir = if ([System.IO.Path]::IsPathRooted($Dir)) { $Dir } else { Join-Path (Get-Location).Path $Dir }
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "[EdgeBook] Syncing trading archive into $Dir..." -ForegroundColor Yellow

foreach ($sub in @("trades", "journals", "playbooks", "stats", "lessons", "backtesting", "reports", "mentor")) {
  $p = Join-Path $BaseDir $sub
  if (-not (Test-Path -LiteralPath $p)) {
    New-Item -ItemType Directory -Force -Path $p | Out-Null
  }
}

function Write-EbFile([string]$RelPath, [string]$Content, [bool]$OnlyIfMissing = $false) {
  $full = Join-Path $BaseDir $RelPath
  if ($OnlyIfMissing -and (Test-Path -LiteralPath $full)) { return }
  [System.IO.File]::WriteAllText($full, $Content, $Utf8NoBom)
}

${writeBlocks}

Write-Host ""
Write-Host "  EDGEBOOK · TERMINAL DOSSIER READY" -ForegroundColor Yellow
Write-Host "  Synced ${counts.entries} trades · ${counts.plans} plans · ${counts.challenges} challenges · ${counts.lessons} lessons" -ForegroundColor Green
Write-Host "  agy          Launch mentor" -ForegroundColor Cyan
Write-Host "  .\\view.cmd   View stats & reports" -ForegroundColor Cyan
Write-Host "  .\\sync.ps1   Re-sync from Drive" -ForegroundColor Cyan
Write-Host ""
`;
}

export interface AiChatDossierOptions {
  /** Cap trade transcripts for clipboard/mobile prompts (undefined or Infinity = all trades). */
  maxTrades?: number;
  /** Cap pre-trade plans for compact mode (undefined or Infinity = all plans). */
  maxPlans?: number;
  /** Include full lessons markdown (true for file downloads / Drive dossier; false for compact clipboard copy). */
  includeLessons?: boolean;
}

/**
 * Generates a single self-contained Markdown dossier for mobile & web AI chats
 * (ChatGPT, Claude, Gemini) with zero terminal commands, zero local paths, and zero tokens.
 */
export function generateAiChatDossier(
  bundle: ExportBundle | null,
  options: AiChatDossierOptions = {},
): string {
  const allEntries = bundle?.entries ?? [];
  const challenges = bundle?.challenges ?? [];
  const allPlans = bundle?.plans ?? [];
  const dayLogs = bundle?.dayLogs ?? [];
  const settings: JournalSettings = { ...defaultSettings(), ...(bundle?.settings ?? {}), challenges };
  const lessons = bundle?.lessons ?? [];
  const currency = settings.currency ?? "USD";

  const maxTrades = options.maxTrades && Number.isFinite(options.maxTrades) ? options.maxTrades : Infinity;
  const maxPlans = options.maxPlans && Number.isFinite(options.maxPlans) ? options.maxPlans : Infinity;
  const includeLessons = options.includeLessons ?? true;

  const sortedEntries = [...allEntries].sort(
    (a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0),
  );
  const scopedEntries = Number.isFinite(maxTrades) ? sortedEntries.slice(0, maxTrades) : sortedEntries;
  const truncatedTrades = sortedEntries.length - scopedEntries.length;

  const sortedPlans = [...allPlans].sort(
    (a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || 0) - (a.createdAt || 0),
  );
  const scopedPlans = Number.isFinite(maxPlans) ? sortedPlans.slice(0, maxPlans) : sortedPlans;
  const truncatedPlans = sortedPlans.length - scopedPlans.length;

  const allStats = computeAllStats(allEntries, settings, dayLogs, allPlans);
  const statsMd = statsToMarkdown(allStats, settings);
  const transcriptMd = tradesToMarkdown(scopedEntries, scopedPlans, challenges, new Map(), currency);
  const plansMd = plansToMarkdown(scopedPlans, challenges);
  const reviewsMd = reviewsToMarkdown(settings);
  const noTradeMd = dayLogs.length
    ? [
        "## No-Trade & Discipline Day Logs",
        "",
        ...[...dayLogs]
          .sort((a, b) => b.date.localeCompare(a.date))
          .slice(0, Number.isFinite(maxTrades) ? 20 : dayLogs.length)
          .map((l) => `- **${l.date}**: ${l.reason || "No trades taken"}`),
      ].join("\n")
    : "";

  const traderName = settings.traderName || settings.fullName || "Trader";
  const primaryChallenge = challenges.find((c) => c.id === settings.primaryChallengeId) || challenges[0];
  const updatedIso = new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";

  const challengeLines = challenges.length
    ? challenges.map((c) => {
        const bits = [
          `**${c.name}**`,
          c.firmName ? `(${c.firmName})` : "",
          c.accountStatus ? `· ${c.accountStatus}` : "",
          c.targetBalance ? `· Target: ${c.targetBalance}` : "",
          c.maxDrawdown ? `· Max DD: ${c.maxDrawdown}` : "",
        ].filter(Boolean);
        return `- ${bits.join(" ")}`;
      })
    : ["- None configured"];

  const sections: string[] = [
    `# EdgeBook Trading Journal Dossier — ${traderName}`,
    "",
    `> Updated: ${updatedIso} · ${allEntries.length} trades · ${allPlans.length} plans · ${challenges.length} challenges · Currency: ${currency}`,
    "",
    "## AI Mentor Instructions",
    "You are my institutional trading and psychology mentor (ICT methodology: IPDA, liquidity sweeps, killzones, displacement, Fair Value Gaps, and quantitative risk management).",
    "- Use the pre-computed stats, trade transcripts, pre-trade plans, and reviews below as ground truth.",
    "- Speak naturally like a seasoned mentor—do not recite internal IDs or raw metadata fields unless asked.",
    "- Give crisp, balanced feedback that highlights execution leaks, emotional patterns, and rule breaks alongside what worked.",
    "- Use clean Markdown tables for numeric breakdowns and close deep reviews with 2–3 concrete rules for the next session.",
    "- Wait for my question, or if I just pasted this without a question, start with a brief 3-bullet snapshot of my current form, biggest leak, and ask what I want to audit.",
    "",
    "## Trader Profile & Challenges",
    `- **Trader**: ${traderName}`,
    `- **Primary Account / Challenge**: ${primaryChallenge?.name || "Default"}`,
    `- **Total Recorded**: ${allEntries.length} trades, ${allPlans.length} plans, ${dayLogs.length} no-trade days, ${lessons.length} lessons`,
    "",
    "### Challenges",
    ...challengeLines,
    "",
    "---",
    "",
    statsMd.trim(),
    "",
    "---",
    "",
    truncatedTrades > 0
      ? `> Showing latest ${scopedEntries.length} of ${allEntries.length} trades (${truncatedTrades} older trades omitted for compact chat context; all-time stats above include all ${allEntries.length} trades).\n\n${transcriptMd.trim()}`
      : transcriptMd.trim(),
  ];

  if (scopedPlans.length > 0) {
    sections.push(
      "",
      "---",
      "",
      truncatedPlans > 0
        ? `> Showing latest ${scopedPlans.length} of ${allPlans.length} pre-trade plans.\n\n${plansMd.trim()}`
        : plansMd.trim(),
    );
  }

  if (reviewsMd.trim()) {
    sections.push("", "---", "", reviewsMd.trim());
  }

  if (noTradeMd) {
    sections.push("", "---", "", noTradeMd);
  }

  if (includeLessons && lessons.length > 0) {
    const lessonsMd = lessonsToMarkdown(lessons).trim();
    if (lessonsMd) {
      sections.push("", "---", "", lessonsMd);
    }
  }

  return sections.join("\n") + "\n";
}

