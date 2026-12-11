import { NextResponse } from "next/server";
import {
  fetchMajorForexFactoryEventsServer,
  fetchWeeklyMacroCalendarServer,
  todayNyIso,
} from "@/lib/minato/forexfactory";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope")?.trim().toLowerCase();
  const includeMedium = searchParams.get("includeMedium") === "1" || searchParams.get("includeMedium") === "true";
  const currenciesParam = searchParams.get("currencies")?.trim();
  const currencies = currenciesParam
    ? currenciesParam.split(",").map((c) => c.trim().toUpperCase()).filter(Boolean)
    : scope === "week"
      ? ["USD", "EUR", "GBP", "JPY", "CAD", "AUD"]
      : ["USD"];

  if (scope === "week") {
    const result = await fetchWeeklyMacroCalendarServer({ currencies, includeMedium });
    return NextResponse.json(result);
  }

  const date = searchParams.get("date")?.trim() || todayNyIso();
  const result = await fetchMajorForexFactoryEventsServer(date, currencies, false);
  return NextResponse.json(result);
}
