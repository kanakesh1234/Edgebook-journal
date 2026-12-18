import assert from "node:assert/strict";
import {
  DEFAULT_MIN_DATE,
  clampYearMonth,
  decadePageStart,
  parseTypedReplayDate,
  parseYmdParts,
  shiftDateByMonths,
  stepCalendarDay,
  typedDateErrorMessage,
} from "../../src/lib/backtesting/calendar-dates.ts";

const MIN = DEFAULT_MIN_DATE; // "2010-01-01"
const MAX = "2026-12-17";

// 1) Parse valid YYYY-MM-DD and DD/MM/YYYY dates
assert.deepEqual(parseTypedReplayDate("2019-06-14", MIN, MAX), { ok: true, key: "2019-06-14" });
assert.deepEqual(parseTypedReplayDate("14/06/2019", MIN, MAX), { ok: true, key: "2019-06-14" });
assert.deepEqual(parseTypedReplayDate("4/6/2019", MIN, MAX), { ok: true, key: "2019-06-04" });
assert.deepEqual(parseTypedReplayDate("2010-01-01", MIN, MAX), { ok: true, key: "2010-01-01" });

// 2) Reject invalid, weekend, pre-minimum, and future dates
assert.deepEqual(parseTypedReplayDate("2020-02-30", MIN, MAX), { ok: false, reason: "invalid" });
assert.deepEqual(parseTypedReplayDate("32/01/2020", MIN, MAX), { ok: false, reason: "invalid" });
assert.deepEqual(parseTypedReplayDate("2026-12-12", MIN, MAX), { ok: false, reason: "weekend" }); // Saturday
assert.deepEqual(parseTypedReplayDate("13/12/2026", MIN, MAX), { ok: false, reason: "weekend" }); // Sunday
assert.deepEqual(parseTypedReplayDate("2009-12-31", MIN, MAX), { ok: false, reason: "before-min" });
assert.deepEqual(parseTypedReplayDate("2026-12-18", MIN, MAX), { ok: false, reason: "after-max" });
assert.deepEqual(parseTypedReplayDate("not-a-date", MIN, MAX), { ok: false, reason: "format" });
assert.deepEqual(parseTypedReplayDate("2019-", MIN, MAX), { ok: false, reason: "incomplete" });
assert.equal(typedDateErrorMessage("incomplete", MIN), null);
assert.ok(typedDateErrorMessage("weekend", MIN));

// 3) Calendar YYYY-MM-DD strict validation
assert.equal(parseYmdParts("2020-02-29")?.d, 29); // leap year
assert.equal(parseYmdParts("2019-02-29"), null); // non-leap year

// 4) Decade grid pagination (12-year blocks centered at 2016..2027)
assert.equal(decadePageStart(2026), 2016);
assert.equal(decadePageStart(2019), 2016);
assert.equal(decadePageStart(2016), 2016);
assert.equal(decadePageStart(2015), 2004);

// 5) Month clamping at min/max edges
assert.deepEqual(clampYearMonth(2008, 4, MIN, MAX), { y: 2010, m: 0 });
assert.deepEqual(clampYearMonth(2027, 2, MIN, MAX), { y: 2026, m: 11 });
assert.deepEqual(clampYearMonth(2019, 5, "2018-06-01", MAX), { y: 2019, m: 5 });
assert.deepEqual(clampYearMonth(2018, 2, "2018-06-01", MAX), { y: 2018, m: 5 });

// 6) Arrow stepping skips weekends cleanly
assert.equal(stepCalendarDay("2026-12-11", 1, MIN, MAX), "2026-12-14"); // Fri +1 -> Mon
assert.equal(stepCalendarDay("2026-12-14", -1, MIN, MAX), "2026-12-11"); // Mon -1 -> Fri
assert.equal(stepCalendarDay("2026-12-10", 7, MIN, MAX), "2026-12-17"); // Thu +7 -> Thu

// 7) Month/Year PageUp / PageDown & Shift+PageUp / Shift+PageDown navigation
assert.equal(shiftDateByMonths("2026-12-10", -12, MIN, MAX), "2025-12-10");
assert.equal(shiftDateByMonths("2026-12-10", -84, MIN, MAX), "2019-12-10"); // 7 years back cleanly
assert.equal(shiftDateByMonths("2026-11-30", -1, MIN, MAX), "2026-10-30");

console.log("calendar-dates tests passed");
