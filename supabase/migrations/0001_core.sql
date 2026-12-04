-- 0001_core.sql
create extension if not exists pgcrypto;

create or replace function set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  github_login text not null,
  github_user_id bigint,
  display_name text,
  avatar_url text,
  default_platforms text[] not null default '{linkedin}'
    check (default_platforms <@ array['linkedin','x','devto','hashnode']),
  auto_publish boolean not null default false,  -- applies to trigger='tag' runs only
  org_id uuid,                                  -- reserved for teams, unused in v1
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on profiles
  for each row execute function set_updated_at();

create table repos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  github_repo_id bigint not null,
  full_name text not null,
  default_branch text not null default 'main',
  is_private boolean not null default true,
  installation_id bigint,
  mode text not null default 'tag' check (mode in ('tag','auto')),
  paused boolean not null default false,
  org_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, github_repo_id)
);
create trigger repos_updated before update on repos
  for each row execute function set_updated_at();

create table agent_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  repo_id uuid not null references repos(id) on delete cascade,
  trigger text not null check (trigger in ('tag','auto','manual')),
  sha_from text,                       -- null = new branch; server resolves via merge-base
  sha_to text not null,
  branch text,
  commit_messages jsonb not null default '[]',
  platforms text[] not null default '{}'
    check (platforms <@ array['linkedin','x','devto','hashnode']),
  status text not null default 'queued' check (status in
    ('queued','investigating','waiting_for_user','drafting','ready','failed','cancelled')),
  skipped_reason text,                 -- set when the agent decides not to post (auto mode)
  error text,
  locked_at timestamptz,
  locked_by text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index agent_runs_dedupe on agent_runs (repo_id, sha_to, trigger)
  where trigger <> 'manual';
create index agent_runs_queue on agent_runs (created_at) where status = 'queued';
create index agent_runs_user on agent_runs (user_id, created_at desc);

create table agent_run_events (
  id bigint generated always as identity primary key,
  run_id uuid not null references agent_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('status','tool','note')),
  message text not null,
  created_at timestamptz not null default now()
);
create index agent_run_events_run on agent_run_events (run_id, id);

create table agent_questions (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references agent_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  question text not null,
  options jsonb,                       -- optional array of strings
  allow_free_text boolean not null default true,
  answer text,
  status text not null default 'pending' check (status in ('pending','answered','skipped')),
  created_at timestamptz not null default now(),
  answered_at timestamptz
);
create index agent_questions_pending on agent_questions (user_id) where status = 'pending';

create table drafts (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references agent_runs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  repo_id uuid not null references repos(id) on delete cascade,
  platform text not null check (platform in ('linkedin','x','devto','hashnode')),
  title text,                          -- used by devto/hashnode
  original_content text not null,      -- as generated; never mutated
  final_content text not null,         -- user-edited; starts equal to original_content
  is_suggestion boolean not null default false,  -- true = from untagged push in auto mode
  status text not null default 'draft' check (status in
    ('draft','approved','rejected','publishing','published','failed')),
  parent_draft_id uuid references drafts(id) on delete set null,
  scheduled_at timestamptz,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger drafts_updated before update on drafts
  for each row execute function set_updated_at();
create index drafts_user_status on drafts (user_id, status, created_at desc);

create table media (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  run_id uuid references agent_runs(id) on delete cascade,
  draft_id uuid references drafts(id) on delete cascade,
  type text not null check (type in ('image','video')),
  source text not null check (source in ('user','screenshot','generated')),
  storage_path text not null,          -- '<user_id>/<uuid>.<ext>' in bucket 'media'
  mime_type text not null,
  bytes bigint not null check (bytes > 0),
  created_at timestamptz not null default now()
);
create index media_draft on media (draft_id);

create table posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  draft_id uuid not null unique references drafts(id) on delete cascade,
  platform text not null check (platform in ('linkedin','x','devto','hashnode')),
  external_id text,
  url text,
  published_at timestamptz not null default now(),
  metrics jsonb not null default '{}'
);
create index posts_user on posts (user_id, published_at desc);

create table integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null check (platform in ('linkedin','x','devto','hashnode')),
  account_label text,
  credentials_encrypted text not null, -- base64(iv||ciphertext||tag), AES-256-GCM
  status text not null default 'active' check (status in ('active','expired','revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, platform)
);
create trigger integrations_updated before update on integrations
  for each row execute function set_updated_at();

create table style_profile (
  user_id uuid primary key references auth.users(id) on delete cascade,
  summary text not null default '',
  examples jsonb not null default '[]',   -- last 10 approved final_content snippets
  updated_at timestamptz not null default now()
);

create table device_codes (
  device_code text primary key,            -- 32 random bytes, hex; held by the CLI
  user_code text not null unique,          -- 8 chars, A-Z2-9 minus ambiguous, shown to user
  status text not null default 'pending' check (status in ('pending','approved','consumed','expired')),
  user_id uuid references auth.users(id) on delete cascade,
  session_encrypted text,                  -- encrypted refresh token, set on approval, single use
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
