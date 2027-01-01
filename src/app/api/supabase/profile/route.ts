import { NextResponse } from "next/server";
import { clientKey, rateLimited, sessionOf } from "@/lib/server/auth";
import { createSupabaseUserRlsClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

function classifyPostgrestError(err: { code?: string; message?: string } | null): {
  status: number;
  error: string;
  message: string;
} {
  const code = err?.code ?? "";
  if (code === "PGRST301" || code === "PGRST302" || code === "PGRST303") {
    return {
      status: 503,
      error: "supabase_jwt_key_not_registered",
      message:
        "Supabase rejected the ES256 RLS JWT. Import the matching ES256 public key in Supabase Authentication > JWT Signing Keys and set SUPABASE_RLS_JWT_KEY_ID.",
    };
  }
  if (code === "PGRST205" || code === "42P01") {
    return {
      status: 503,
      error: "supabase_schema_not_migrated",
      message:
        "The edgebook_profiles table is not yet created in Supabase. Review and apply supabase/migrations/20261213000001_edgebook_core_schema.sql.",
    };
  }
  if (code === "23505") {
    return { status: 409, error: "handle_taken", message: "That handle is already taken." };
  }
  return {
    status: 502,
    error: "supabase_query_failed",
    message: err?.message ?? "Supabase request failed.",
  };
}

/**
 * GET /api/supabase/profile
 * Reads the authenticated user's profile row from Supabase under strict RLS (`auth.uid()`).
 */
export async function GET(request: Request) {
  const session = sessionOf(request);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (rateLimited(`supabase-profile-get:${clientKey(request, session.email)}`, 60, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const rls = createSupabaseUserRlsClient(session);
  if (!rls) {
    return NextResponse.json(
      { error: "supabase_not_configured", message: "Supabase RLS credentials are not configured." },
      { status: 503 },
    );
  }

  const { data, error } = await rls.client
    .from("edgebook_profiles")
    .select("user_id, display_name, handle, edge_points, share_journal_with_friends, created_at, updated_at")
    .eq("user_id", rls.userId)
    .maybeSingle();

  if (error) {
    const mapped = classifyPostgrestError(error);
    return NextResponse.json({ error: mapped.error, message: mapped.message }, { status: mapped.status });
  }

  return NextResponse.json({ profile: data ?? null });
}

/**
 * PATCH /api/supabase/profile
 * Upserts the authenticated user's own profile row in Supabase under strict RLS (`auth.uid()`).
 */
export async function PATCH(request: Request) {
  const session = sessionOf(request);
  if (!session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (rateLimited(`supabase-profile-patch:${clientKey(request, session.email)}`, 20, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const rls = createSupabaseUserRlsClient(session);
  if (!rls) {
    return NextResponse.json(
      { error: "supabase_not_configured", message: "Supabase RLS credentials are not configured." },
      { status: 503 },
    );
  }

  let body: { displayName?: unknown; handle?: unknown; shareJournalWithFriends?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const displayName =
    typeof body.displayName === "string" && body.displayName.trim()
      ? body.displayName.trim().slice(0, 80)
      : session.name || session.email.split("@")[0];

  const rawHandle = typeof body.handle === "string" ? body.handle.trim().toLowerCase().replace(/^@/, "") : "";
  if (body.handle !== undefined && !HANDLE_RE.test(rawHandle)) {
    return NextResponse.json(
      { error: "invalid_handle", message: "Handle must be 3-24 lowercase letters, digits, or underscores." },
      { status: 400 },
    );
  }

  const shareJournalWithFriends =
    typeof body.shareJournalWithFriends === "boolean" ? body.shareJournalWithFriends : true;

  const fallbackHandle =
    rawHandle ||
    `${session.email.split("@")[0].toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 14) || "trader"}_${rls.userId.slice(0, 6)}`;

  const { data, error } = await rls.client
    .from("edgebook_profiles")
    .upsert(
      {
        user_id: rls.userId,
        google_sub: session.sub || null,
        email: session.email.toLowerCase(),
        display_name: displayName,
        handle: fallbackHandle,
        share_journal_with_friends: shareJournalWithFriends,
      },
      { onConflict: "user_id" },
    )
    .select("user_id, display_name, handle, edge_points, share_journal_with_friends, created_at, updated_at")
    .single();

  if (error) {
    const mapped = classifyPostgrestError(error);
    return NextResponse.json({ error: mapped.error, message: mapped.message }, { status: mapped.status });
  }

  return NextResponse.json({ profile: data });
}
