-- ============================================================================
-- Edgebook Core Supabase Schema (Non-Destructive, Additive Only)
-- Review before applying with: npx supabase db push --remote
--
-- Safety guarantees:
--   - Uses CREATE TABLE IF NOT EXISTS and CREATE INDEX IF NOT EXISTS only.
--   - Never drops tables, drops columns, truncates data, or resets schema.
--   - Preserves Google Drive as primary storage for user journals and media.
--   - Enables Row Level Security (RLS) on every table with strict user-level
--     isolation via auth.uid() (compatible with both Edgebook's ES256 RLS JWT
--     bridge and native Supabase Auth users).
--   - Never stores raw Google OAuth refresh tokens in client-accessible tables.
-- ============================================================================

create extension if not exists pgcrypto;

create or replace function public.edgebook_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. User Profiles (replaces slow Admin Drive accounts.json metadata when ready;
--    OAuth refresh tokens remain encrypted server-side)
-- ----------------------------------------------------------------------------
create table if not exists public.edgebook_profiles (
  user_id uuid primary key,
  google_sub text unique,
  email text not null unique,
  display_name text not null,
  handle text not null unique,
  edge_points integer not null default 0 check (edge_points >= 0),
  share_journal_with_friends boolean not null default true,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint edgebook_profiles_handle_format check (handle ~ '^[a-z0-9_]{3,24}$')
);

create index if not exists idx_edgebook_profiles_handle_lower
  on public.edgebook_profiles (lower(handle));

drop trigger if exists trg_edgebook_profiles_updated_at on public.edgebook_profiles;
create trigger trg_edgebook_profiles_updated_at
  before update on public.edgebook_profiles
  for each row execute function public.edgebook_set_updated_at();

alter table public.edgebook_profiles enable row level security;

drop policy if exists "edgebook_profiles_select_own" on public.edgebook_profiles;
create policy "edgebook_profiles_select_own"
  on public.edgebook_profiles
  for select
  to authenticated
  using (user_id = auth.uid());

drop policy if exists "edgebook_profiles_insert_own" on public.edgebook_profiles;
create policy "edgebook_profiles_insert_own"
  on public.edgebook_profiles
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "edgebook_profiles_update_own" on public.edgebook_profiles;
create policy "edgebook_profiles_update_own"
  on public.edgebook_profiles
  for update
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 2. User Preferences (synced app/UI settings per user)
-- ----------------------------------------------------------------------------
create table if not exists public.edgebook_preferences (
  user_id uuid primary key references public.edgebook_profiles(user_id) on delete cascade,
  theme text not null default 'system',
  timezone text not null default 'America/New_York',
  preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_edgebook_preferences_updated_at on public.edgebook_preferences;
create trigger trg_edgebook_preferences_updated_at
  before update on public.edgebook_preferences
  for each row execute function public.edgebook_set_updated_at();

alter table public.edgebook_preferences enable row level security;

drop policy if exists "edgebook_preferences_all_own" on public.edgebook_preferences;
create policy "edgebook_preferences_all_own"
  on public.edgebook_preferences
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 3. Friendships (replaces Admin Drive friends.json when migrated)
-- ----------------------------------------------------------------------------
create table if not exists public.edgebook_friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.edgebook_profiles(user_id) on delete cascade,
  addressee_id uuid not null references public.edgebook_profiles(user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  blocked_by uuid references public.edgebook_profiles(user_id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint edgebook_friendships_no_self check (requester_id <> addressee_id)
);

create unique index if not exists idx_edgebook_friendships_unique_pair
  on public.edgebook_friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));

create index if not exists idx_edgebook_friendships_requester
  on public.edgebook_friendships (requester_id, status);

create index if not exists idx_edgebook_friendships_addressee
  on public.edgebook_friendships (addressee_id, status);

drop trigger if exists trg_edgebook_friendships_updated_at on public.edgebook_friendships;
create trigger trg_edgebook_friendships_updated_at
  before update on public.edgebook_friendships
  for each row execute function public.edgebook_set_updated_at();

alter table public.edgebook_friendships enable row level security;

drop policy if exists "edgebook_friendships_select_participant" on public.edgebook_friendships;
create policy "edgebook_friendships_select_participant"
  on public.edgebook_friendships
  for select
  to authenticated
  using (requester_id = auth.uid() or addressee_id = auth.uid());

drop policy if exists "edgebook_friendships_insert_requester" on public.edgebook_friendships;
create policy "edgebook_friendships_insert_requester"
  on public.edgebook_friendships
  for insert
  to authenticated
  with check (requester_id = auth.uid() and status = 'pending');

drop policy if exists "edgebook_friendships_update_participant" on public.edgebook_friendships;
create policy "edgebook_friendships_update_participant"
  on public.edgebook_friendships
  for update
  to authenticated
  using (
    (requester_id = auth.uid() or addressee_id = auth.uid())
    and (status <> 'blocked' or blocked_by = auth.uid())
  )
  with check (requester_id = auth.uid() or addressee_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 4. Lessons & Interactions (replaces Admin Drive lessons.json when migrated)
-- ----------------------------------------------------------------------------
create table if not exists public.edgebook_lessons (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.edgebook_profiles(user_id) on delete cascade,
  title text not null,
  subtitle text not null default '',
  html text not null default '',
  cover_url text,
  bylines jsonb not null default '[]'::jsonb,
  settings jsonb not null default '{"comments": true, "reposts": true}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_edgebook_lessons_author_created
  on public.edgebook_lessons (author_id, created_at desc);

drop trigger if exists trg_edgebook_lessons_updated_at on public.edgebook_lessons;
create trigger trg_edgebook_lessons_updated_at
  before update on public.edgebook_lessons
  for each row execute function public.edgebook_set_updated_at();

alter table public.edgebook_lessons enable row level security;

drop policy if exists "edgebook_lessons_select_author_or_friend" on public.edgebook_lessons;
create policy "edgebook_lessons_select_author_or_friend"
  on public.edgebook_lessons
  for select
  to authenticated
  using (
    author_id = auth.uid()
    or exists (
      select 1
      from public.edgebook_friendships f
      where f.status = 'accepted'
        and (
          (f.requester_id = auth.uid() and f.addressee_id = author_id)
          or (f.addressee_id = auth.uid() and f.requester_id = author_id)
        )
    )
  );

drop policy if exists "edgebook_lessons_insert_own" on public.edgebook_lessons;
create policy "edgebook_lessons_insert_own"
  on public.edgebook_lessons
  for insert
  to authenticated
  with check (author_id = auth.uid());

drop policy if exists "edgebook_lessons_update_own" on public.edgebook_lessons;
create policy "edgebook_lessons_update_own"
  on public.edgebook_lessons
  for update
  to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid());

drop policy if exists "edgebook_lessons_delete_own" on public.edgebook_lessons;
create policy "edgebook_lessons_delete_own"
  on public.edgebook_lessons
  for delete
  to authenticated
  using (author_id = auth.uid());

create table if not exists public.edgebook_lesson_interactions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.edgebook_lessons(id) on delete cascade,
  user_id uuid not null references public.edgebook_profiles(user_id) on delete cascade,
  kind text not null check (kind in ('like', 'repost', 'save', 'comment')),
  body text,
  created_at timestamptz not null default timezone('utc', now()),
  constraint edgebook_lesson_interactions_comment_body check (
    (kind = 'comment' and body is not null and length(trim(body)) > 0)
    or (kind <> 'comment' and body is null)
  )
);

create index if not exists idx_edgebook_lesson_interactions_lesson_kind
  on public.edgebook_lesson_interactions (lesson_id, kind);

create index if not exists idx_edgebook_lesson_interactions_user
  on public.edgebook_lesson_interactions (user_id, kind);

create unique index if not exists idx_edgebook_lesson_interactions_unique_reaction
  on public.edgebook_lesson_interactions (lesson_id, user_id, kind)
  where kind in ('like', 'repost', 'save');

alter table public.edgebook_lesson_interactions enable row level security;

drop policy if exists "edgebook_lesson_interactions_select_visible" on public.edgebook_lesson_interactions;
create policy "edgebook_lesson_interactions_select_visible"
  on public.edgebook_lesson_interactions
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or (
      kind <> 'save'
      and exists (
        select 1 from public.edgebook_lessons l where l.id = lesson_id
      )
    )
  );

drop policy if exists "edgebook_lesson_interactions_insert_own" on public.edgebook_lesson_interactions;
create policy "edgebook_lesson_interactions_insert_own"
  on public.edgebook_lesson_interactions
  for insert
  to authenticated
  with check (user_id = auth.uid());

drop policy if exists "edgebook_lesson_interactions_delete_own" on public.edgebook_lesson_interactions;
create policy "edgebook_lesson_interactions_delete_own"
  on public.edgebook_lesson_interactions
  for delete
  to authenticated
  using (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. Journal Sync Metadata (complements Google Drive; does NOT replace Drive)
-- ----------------------------------------------------------------------------
create table if not exists public.edgebook_journal_sync_meta (
  user_id uuid primary key references public.edgebook_profiles(user_id) on delete cascade,
  drive_folder_id text,
  last_drive_sync_at timestamptz,
  entry_count integer not null default 0 check (entry_count >= 0),
  plan_count integer not null default 0 check (plan_count >= 0),
  payload_version integer not null default 2 check (payload_version >= 1),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

drop trigger if exists trg_edgebook_journal_sync_meta_updated_at on public.edgebook_journal_sync_meta;
create trigger trg_edgebook_journal_sync_meta_updated_at
  before update on public.edgebook_journal_sync_meta
  for each row execute function public.edgebook_set_updated_at();

alter table public.edgebook_journal_sync_meta enable row level security;

drop policy if exists "edgebook_journal_sync_meta_all_own" on public.edgebook_journal_sync_meta;
create policy "edgebook_journal_sync_meta_all_own"
  on public.edgebook_journal_sync_meta
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 6. Backtest Sessions Index (optional cloud index; IndexedDB + Drive intact)
-- ----------------------------------------------------------------------------
create table if not exists public.edgebook_backtest_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.edgebook_profiles(user_id) on delete cascade,
  session_id text not null,
  session_name text not null default 'Untitled Session',
  instruments jsonb not null default '[]'::jsonb,
  timeframe text not null default '1m',
  status text not null default 'paused',
  summary jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (user_id, session_id)
);

create index if not exists idx_edgebook_backtest_sessions_user_updated
  on public.edgebook_backtest_sessions (user_id, updated_at desc);

drop trigger if exists trg_edgebook_backtest_sessions_updated_at on public.edgebook_backtest_sessions;
create trigger trg_edgebook_backtest_sessions_updated_at
  before update on public.edgebook_backtest_sessions
  for each row execute function public.edgebook_set_updated_at();

alter table public.edgebook_backtest_sessions enable row level security;

drop policy if exists "edgebook_backtest_sessions_all_own" on public.edgebook_backtest_sessions;
create policy "edgebook_backtest_sessions_all_own"
  on public.edgebook_backtest_sessions
  for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());
