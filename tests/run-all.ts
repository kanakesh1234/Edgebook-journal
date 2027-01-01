import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const testModules = [
  "./matrix/progression.test.ts",
  "./practice/coach.test.ts",
  "./practice/consistency.test.ts",
  "./practice/game.test.ts",
  "./practice/ict-lab.test.ts",
  "./practice/pacing.test.ts",
  "./practice/xp.test.ts",
  "./practice/focus.test.ts",
  "./friends/state.test.ts",
  "./friends/comments.test.ts",
  "./feed/feed.test.ts",
  "./journal/weekly-review.test.ts",
  "./backtesting/drawings.test.ts",
  "./backtesting/mobile-utils.test.ts",
  "./backtesting/order-engine.test.ts",
  "./backtesting/replay-trading.test.ts",
  "./backtesting/prop-challenge.test.ts",
  "./backtesting/breach-handling.test.ts",
  "./backtesting/insights-parity.test.ts",
  "./backtesting/payout-lifecycle.test.ts",
  "./backtesting/time-window.test.ts",
  "./backtesting/session-persistence.test.ts",
  "./backtesting/replay-strategies.test.ts",
  "./backtesting/calendar-dates.test.ts",
  "./backtesting/journal-replay.test.ts",
  "./backtesting/lse-client.test.ts",
  "./backtesting/full-year-and-updates.test.ts",
  "./backtesting/multi-chart-and-tf.test.ts",
  "./backtesting/indicators.test.ts",
  "./backtesting/instrument-selection.test.ts",
  "./backtesting/scale-transfer.test.ts",
  "./backtesting/concept-engine.test.ts",
  "./concept-engine/rule-audit.test.ts",
  "./concept-engine/importance.test.ts",
  "./concept-engine/auto-mark.test.ts",
  "./journal/tagging.test.ts",
  "./journal/outlook.test.ts",
  "./journal/plan-intervention.test.ts",
  "./journal/quick-plan-sync.test.ts",
  "./journal/safari-blank-window.test.ts",
  "./journal/stop-trail.test.ts",
  "../src/lib/csv-import.test.ts",
  "../src/lib/practice/math/math.test.ts",
  "./minato/mind-engine.test.ts",
  "./minato/evals.test.ts",
  "./minato/format.test.ts",
  "./minato/lane.test.ts",
  "./minato/brain2.test.ts",
  "./minato/agent.test.ts",
  "./minato/resilience.test.ts",
  "./minato/intelligence-engine.test.ts",
  "./journal/export-zip.test.ts",
  "./journal/remove-screen-recording.test.ts",
  "./journal/prop-engine.test.ts",
  "./journal/stats-behaviour.test.ts",
  "./journal/what-if.test.ts",
  "./journal/monte-carlo.test.ts",
  "./journal/stats-deep.test.ts",
  "./journal/balance-privacy.test.ts",
  "./journal/firm-logos.test.ts",
  "./journal/trade-lifecycle.test.ts",
  "./journal/live-plan-sync.test.ts",
  "./journal/silent-trade-capture.test.ts",
  "./journal/discipline-rules.test.ts",
  "./journal/edge-score.test.ts",
  "./journal/playbook-pro.test.ts",
  "./journal/partial-exits.test.ts",
  "./journal/dashboard-advice.test.ts",
  "./security/mobile-auth.test.ts",
  "./math-edge.test.ts",
];

// Run each test module in an isolated Node process so module-level singletons
// (such as IndexedDB handles and Zustand stores) never leak between files.
const CONCURRENCY = 4;
let nextIdx = 0;
let passed = 0;
const failures: Array<{ mod: string; code: number | null; output: string }> = [];

function runOne(mod: string): Promise<void> {
  const absPath = path.resolve(__dirname, mod);
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...process.execArgv, absPath], {
      cwd: path.resolve(__dirname, ".."),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (d) => {
      out += d.toString();
    });
    child.stderr.on("data", (d) => {
      out += d.toString();
    });
    child.on("close", (code) => {
      if (code === 0) {
        passed++;
      } else {
        failures.push({ mod, code, output: out });
      }
      resolve();
    });
  });
}

async function worker() {
  while (nextIdx < testModules.length) {
    const mod = testModules[nextIdx++]!;
    await runOne(mod);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));

if (failures.length > 0) {
  for (const f of failures) {
    console.error(`\nFAIL ${f.mod} (exit ${f.code}):\n${f.output}`);
  }
  console.error(`\n${passed}/${testModules.length} test files passed, ${failures.length} failed.`);
  process.exit(1);
}

console.log(`All ${passed}/${testModules.length} test files passed.`);
