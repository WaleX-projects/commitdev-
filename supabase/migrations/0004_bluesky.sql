alter table profiles drop constraint profiles_default_platforms_check;
alter table profiles add constraint profiles_default_platforms_check
  check (default_platforms <@ array['linkedin','x','devto','hashnode','bluesky']);

alter table agent_runs drop constraint agent_runs_platforms_check;
alter table agent_runs add constraint agent_runs_platforms_check
  check (platforms <@ array['linkedin','x','devto','hashnode','bluesky']);

alter table drafts drop constraint drafts_platform_check;
alter table drafts add constraint drafts_platform_check
  check (platform in ('linkedin','x','devto','hashnode','bluesky'));

alter table posts drop constraint posts_platform_check;
alter table posts add constraint posts_platform_check
  check (platform in ('linkedin','x','devto','hashnode','bluesky'));

alter table integrations drop constraint integrations_platform_check;
alter table integrations add constraint integrations_platform_check
  check (platform in ('linkedin','x','devto','hashnode','bluesky'));

create table bluesky_oauth_states (
  state_key text primary key,
  state_encrypted text not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table bluesky_oauth_states enable row level security;

create table bluesky_oauth_sessions (
  did text primary key,
  user_id uuid references auth.users(id) on delete cascade,
  session_encrypted text not null,
  updated_at timestamptz not null default now()
);
alter table bluesky_oauth_sessions enable row level security;
create index bluesky_oauth_sessions_user on bluesky_oauth_sessions (user_id);
