import assert from "node:assert/strict";
import { computeStreakFreezeSummary } from "../../src/lib/streak-freeze.ts";

// 1. Fresh initialization in December grants 1 freeze of 3 stored.
const init = computeStreakFreezeSummary(undefined, [], [], "2026-12-22");
assert.equal(init.stored, 1);
assert.equal(init.maxStored, 3);
assert.equal(init.monthName, "December");
assert.equal(init.grantedThisMonth, true);
assert.equal(init.streak, 0);
assert.equal(init.changed, true);

// 2. New month rollover increments stored freeze up to cap of 3.
const roll = computeStreakFreezeSummary(
  { stored: 2, lastGrantedMonth: "2026-11", frozenDates: [] },
  [],
  [],
  "2026-12-02",
);
assert.equal(roll.stored, 3);
assert.equal(roll.grantedThisMonth, true);

const capped = computeStreakFreezeSummary(
  { stored: 3, lastGrantedMonth: "2026-11", frozenDates: [] },
  [],
  [],
  "2026-12-02",
);
assert.equal(capped.stored, 3);

// 3. Covers a missed weekday (Mon 2026-12-21) to preserve a multi-day Mon-Fri streak.
const protectedStreak = computeStreakFreezeSummary(
  { stored: 1, lastGrantedMonth: "2026-12", frozenDates: [] },
  [
    { date: "2026-12-16" }, // Wed
    { date: "2026-12-17" }, // Thu
    { date: "2026-12-18" }, // Fri
    // Sat/Sun 19-20 skipped cleanly
    // Mon 2026-12-21 missed -> auto-covered by 1 freeze
    { date: "2026-12-22" }, // Tue (today)
  ],
  [],
  "2026-12-22",
);
assert.equal(protectedStreak.streak, 4, "all 4 active weekdays stay intact");
assert.equal(protectedStreak.stored, 0, "1 stored freeze consumed");
assert.deepEqual(protectedStreak.nextState.frozenDates, ["2026-12-21"]);
assert.equal(protectedStreak.lastFrozenDate, "2026-12-21");

// 4. Does NOT burn freezes across a long dead gap larger than stored freezes.
const noWaste = computeStreakFreezeSummary(
  { stored: 1, lastGrantedMonth: "2026-12", frozenDates: [] },
  [
    { date: "2026-12-01" }, // old trade 3 weeks ago
    { date: "2026-12-22" }, // today
  ],
  [],
  "2026-12-22",
);
assert.equal(noWaste.streak, 1);
assert.equal(noWaste.stored, 1, "freeze is preserved instead of burned on dead gap");
assert.deepEqual(noWaste.nextState.frozenDates, []);
