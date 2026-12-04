-- 0002_rls.sql
alter table profiles enable row level security;
alter table repos enable row level security;
alter table agent_runs enable row level security;
alter table agent_run_events enable row level security;
alter table agent_questions enable row level security;
alter table drafts enable row level security;
alter table media enable row level security;
alter table posts enable row level security;
alter table integrations enable row level security;
alter table style_profile enable row level security;
alter table device_codes enable row level security;  -- no policies: service role only

create policy profiles_self on profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy repos_own on repos for all using (user_id = auth.uid()) with check (user_id = auth.uid());

-- clients may create runs (the git hook does this) and cancel them; the worker owns all other transitions
create policy runs_select on agent_runs for select using (user_id = auth.uid());
create policy runs_insert on agent_runs for insert
  with check (user_id = auth.uid() and status = 'queued'
    and exists (select 1 from repos r where r.id = repo_id and r.user_id = auth.uid()));
create policy runs_cancel on agent_runs for update
  using (user_id = auth.uid() and status in ('queued','investigating','waiting_for_user'))
  with check (user_id = auth.uid() and status = 'cancelled');

create policy events_select on agent_run_events for select using (user_id = auth.uid());

-- clients answer or skip questions; they cannot edit the question itself
create policy questions_select on agent_questions for select using (user_id = auth.uid());
create policy questions_answer on agent_questions for update
  using (user_id = auth.uid() and status = 'pending')
  with check (user_id = auth.uid() and status in ('answered','skipped'));

-- clients edit final_content/scheduled_at/title and reject; approval and publishing go through the server
create policy drafts_select on drafts for select using (user_id = auth.uid());
create policy drafts_edit on drafts for update
  using (user_id = auth.uid() and status = 'draft')
  with check (user_id = auth.uid() and status in ('draft','rejected'));

create policy media_own on media for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy posts_select on posts for select using (user_id = auth.uid());
create policy style_select on style_profile for select using (user_id = auth.uid());
create policy style_update on style_profile for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- integrations: clients may read metadata and delete; credentials are never exposed to clients
create policy integrations_select on integrations for select using (user_id = auth.uid());
create policy integrations_delete on integrations for delete using (user_id = auth.uid());
revoke all on integrations from authenticated, anon;
grant select (id, user_id, platform, account_label, status, created_at, updated_at) on integrations to authenticated;
grant delete on integrations to authenticated;

-- column-level hardening: clients cannot touch immutable draft fields
revoke update on drafts from authenticated;
grant update (final_content, title, scheduled_at, status) on drafts to authenticated;
