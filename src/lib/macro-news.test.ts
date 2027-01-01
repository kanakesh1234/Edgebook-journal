import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyMacroEventFamily,
  getMacroEventsForDate,
  inferRelevantCurrencies,
  matchMacroEventsToTrade,
  mergeMacroCalendarEvents,
  type MacroCalendarEvent,
} from "./macro-news";
import { computeBiasAnalytics } from "./bias-analytics";
import type { JournalEntry } from "./types";

function makeEvent(overrides: Partial<MacroCalendarEvent> = {}): MacroCalendarEvent {
  const name = overrides.name ?? "CPI m/m";
  const time = overrides.time ?? "08:30";
  return {
    id: overrides.id ?? "ev-cpi-2026-05-13",
    date: overrides.date ?? "2026-05-13",
    time,
    timeLabel: overrides.timeLabel ?? `${time} NY`,
    name,
    currency: overrides.currency ?? "USD",
    impact: overrides.impact ?? "High",
    eventFamily: overrides.eventFamily ?? classifyMacroEventFamily(name),
    forecast: overrides.forecast ?? "0.3%",
    previous: overrides.previous ?? "0.2%",
    actual: overrides.actual,
    source: overrides.source ?? "forexfactory",
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: overrides.id ?? "tr-1",
    date: overrides.date ?? "2026-05-13",
    pnl: overrides.pnl ?? 250,
    rr: overrides.rr ?? 2.0,
    instrument: overrides.instrument ?? "MNQ",
    direction: overrides.direction ?? "long",
    setup: overrides.setup ?? "Opening Range",
    notes: overrides.notes ?? "",
    images: overrides.images ?? [],
    createdAt: overrides.createdAt ?? 1_700_000_000_000,
    updatedAt: overrides.updatedAt ?? 1_700_000_000_000,
    ...overrides,
  };
}

describe("macro-news calendar & association engine", () => {
  it("infers relevant currencies accurately for futures, FX, commodities, and crypto", () => {
    assert.deepEqual(inferRelevantCurrencies("MNQ"), ["USD"]);
    assert.deepEqual(inferRelevantCurrencies("ES"), ["USD"]);
    assert.deepEqual(inferRelevantCurrencies("EURUSD"), ["EUR", "USD"]);
    assert.deepEqual(inferRelevantCurrencies("GBP/JPY"), ["GBP", "JPY"]);
    assert.deepEqual(inferRelevantCurrencies("XAUUSD"), ["USD"]);
    assert.deepEqual(inferRelevantCurrencies("BTCUSD"), ["USD"]);
  });

  it("classifies major US macro event families accurately", () => {
    assert.equal(classifyMacroEventFamily("Core CPI m/m"), "CPI");
    assert.equal(classifyMacroEventFamily("FOMC Statement"), "FOMC / Fed");
    assert.equal(classifyMacroEventFamily("Non-Farm Employment Change"), "NFP / Payrolls");
    assert.equal(classifyMacroEventFamily("Core PPI m/m"), "PPI");
    assert.equal(classifyMacroEventFamily("Unemployment Claims"), "Jobless Claims");
    assert.equal(classifyMacroEventFamily("ISM Manufacturing PMI"), "ISM / PMI");
    assert.equal(classifyMacroEventFamily("Core PCE Price Index m/m"), "PCE");
    assert.equal(classifyMacroEventFamily("Advance GDP q/q"), "GDP");
    assert.equal(classifyMacroEventFamily("Core Retail Sales m/m"), "Retail Sales");
  });

  it("deduplicates and updates revised macro calendar events cleanly", () => {
    const first = makeEvent({
      id: "ff-1",
      date: "2026-05-13",
      time: "08:30",
      name: "CPI m/m",
      forecast: "0.3%",
      updatedAt: 1000,
    });
    const revised = makeEvent({
      id: "ff-1-rev",
      date: "2026-05-13",
      time: "08:30",
      name: "CPI m/m",
      forecast: "0.3%",
      actual: "0.4%",
      updatedAt: 2000,
    });
    const other = makeEvent({
      id: "ff-2",
      date: "2026-05-13",
      time: "14:00",
      name: "FOMC Statement",
      updatedAt: 2000,
    });

    const merged = mergeMacroCalendarEvents([first], [revised, other]);
    assert.equal(merged.length, 2);
    const cpi = merged.find((e) => e.name === "CPI m/m");
    assert.ok(cpi);
    assert.equal(cpi.actual, "0.4%");
    assert.equal(cpi.updatedAt, 2000);
  });

  it("associates 8:30 AM CPI with a 9:30 AM MNQ trade as pre_entry (60 min) with non-causal note", () => {
    const cpi = makeEvent({ date: "2026-05-13", time: "08:30", name: "CPI m/m", currency: "USD", impact: "High" });
    const ctx = matchMacroEventsToTrade({
      date: "2026-05-13",
      instrument: "MNQ",
      entryTime: "09:30",
      exitTime: "09:50",
      events: [cpi],
    });

    assert.ok(ctx);
    assert.equal(ctx.hasTradeWindowNews, true);
    assert.equal(ctx.primaryRelation, "pre_entry");
    assert.equal(ctx.events.length, 1);
    assert.equal(ctx.events[0]!.relation, "pre_entry");
    assert.equal(ctx.events[0]!.deltaMinutes, 60);
    assert.ok(ctx.summaryNote);
    assert.ok(!/\b(caused|because of|due to)\b/i.test(ctx.summaryNote));
  });

  it("classifies close_pre_entry (<=15m), during_trade, and post_exit windows accurately", () => {
    const ism = makeEvent({ id: "ev-ism", date: "2026-05-13", time: "09:45", name: "ISM Services PMI", impact: "High" });
    const closeCtx = matchMacroEventsToTrade({
      date: "2026-05-13",
      instrument: "MNQ",
      entryTime: "09:55",
      exitTime: "10:10",
      events: [ism],
    });
    assert.ok(closeCtx);
    assert.equal(closeCtx.primaryRelation, "close_pre_entry");
    assert.equal(closeCtx.hasTradeWindowNews, true);

    const fomc = makeEvent({ id: "ev-fomc", date: "2026-05-13", time: "14:00", name: "FOMC Statement", impact: "High" });
    const duringCtx = matchMacroEventsToTrade({
      date: "2026-05-13",
      instrument: "MNQ",
      entryTime: "13:45",
      exitTime: "14:15",
      events: [fomc],
    });
    assert.ok(duringCtx);
    assert.equal(duringCtx.primaryRelation, "during_trade");
    assert.equal(duringCtx.hasTradeWindowNews, true);

    const sent = makeEvent({ id: "ev-sent", date: "2026-05-13", time: "10:00", name: "Prelim UoM Consumer Sentiment", impact: "Medium" });
    const postCtx = matchMacroEventsToTrade({
      date: "2026-05-13",
      instrument: "MNQ",
      entryTime: "09:30",
      exitTime: "09:45",
      events: [sent],
    });
    assert.ok(postCtx);
    assert.equal(postCtx.primaryRelation, "post_exit");
    assert.equal(postCtx.hasTradeWindowNews, false);
  });

  it("does not fabricate associations when no relevant event exists or currency is unrelated", () => {
    const eurEvent = makeEvent({ id: "ev-eur", date: "2026-05-13", time: "08:30", name: "ECB Press Conference", currency: "EUR", impact: "High" });
    const ctx = matchMacroEventsToTrade({
      date: "2026-05-13",
      instrument: "MNQ",
      entryTime: "09:30",
      exitTime: "09:45",
      events: [eurEvent],
    });
    assert.equal(ctx, undefined);

    const sameDayList = getMacroEventsForDate([eurEvent], "2026-05-13", "MNQ", true);
    assert.equal(sameDayList.length, 0);
  });

  it("aggregates macro news analytics dimensions accurately without requiring a linked TradePlan", () => {
    const cpi = makeEvent({ id: "ev-cpi", date: "2026-05-13", time: "08:30", name: "CPI m/m", impact: "High" });
    const fomc = makeEvent({ id: "ev-fomc", date: "2026-05-14", time: "14:00", name: "FOMC Statement", impact: "High" });

    const e1 = makeEntry({
      id: "t1",
      date: "2026-05-13",
      pnl: 300,
      rr: 2.0,
      macroContext: matchMacroEventsToTrade({ date: "2026-05-13", instrument: "MNQ", entryTime: "09:30", exitTime: "09:50", events: [cpi] }),
    });
    const e2 = makeEntry({
      id: "t2",
      date: "2026-05-14",
      pnl: -150,
      rr: -1.0,
      macroContext: matchMacroEventsToTrade({ date: "2026-05-14", instrument: "MNQ", entryTime: "13:50", exitTime: "14:10", events: [fomc] }),
    });
    const e3 = makeEntry({
      id: "t3",
      date: "2026-05-15",
      pnl: 200,
      rr: 1.5,
      macroContext: matchMacroEventsToTrade({ date: "2026-05-15", instrument: "MNQ", entryTime: "09:35", exitTime: "09:55", events: [cpi, fomc] }),
    });

    const expRes = computeBiasAnalytics([e1, e2, e3], [], "macro_exposure");
    assert.equal(expRes.coverage.withMacroContext, 2);
    assert.equal(expRes.coverage.macroAssociated, 2);
    const newsRow = expRes.rows.find((r) => r.key === "news_associated");
    const noNewsRow = expRes.rows.find((r) => r.key === "no_relevant_news");
    assert.ok(newsRow && noNewsRow);
    assert.equal(newsRow.trades, 2);
    assert.equal(newsRow.netPnl, 150);
    assert.equal(newsRow.winRate, 0.5);
    assert.equal(noNewsRow.trades, 1);
    assert.equal(noNewsRow.netPnl, 200);

    const famRes = computeBiasAnalytics([e1, e2, e3], [], "macro_family");
    assert.equal(famRes.rows.length, 2);
    assert.ok(famRes.rows.some((r) => r.key === "cpi" && r.netPnl === 300));
    assert.ok(famRes.rows.some((r) => r.key === "fomc / fed" && r.netPnl === -150));

    const timingRes = computeBiasAnalytics([e1, e2, e3], [], "macro_timing");
    assert.ok(timingRes.rows.some((r) => r.key === "pre_entry" && r.trades === 1));
    assert.ok(timingRes.rows.some((r) => r.key === "during_trade" && r.trades === 1));
    assert.ok(timingRes.rows.some((r) => r.key === "no_relevant_news" && r.trades === 1));
  });
});
