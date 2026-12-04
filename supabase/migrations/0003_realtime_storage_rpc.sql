-- 0003_realtime_storage_rpc.sql
alter publication supabase_realtime add table agent_runs, agent_run_events, agent_questions, drafts, posts;

insert into storage.buckets (id, name, public, file_size_limit)
  values ('media','media', false, 52428800) on conflict (id) do nothing;
create policy media_objects_own on storage.objects for all
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- worker claims one queued run atomically
create or replace function claim_next_run(p_worker text)
returns setof agent_runs language plpgsql security definer set search_path = public as $$
begin
  return query
  update agent_runs set status = 'investigating', locked_at = now(), locked_by = p_worker,
         started_at = coalesce(started_at, now())
  where id = (select id from agent_runs where status = 'queued'
              order by created_at for update skip locked limit 1)
  returning *;
end $$;
revoke all on function claim_next_run(text) from public, anon, authenticated;

-- recover runs whose worker died
create or replace function requeue_stale_runs(p_older_than interval default '10 minutes')
returns int language sql security definer set search_path = public as $$
  with u as (
    update agent_runs set status = 'queued', locked_at = null, locked_by = null
    where status in ('investigating','drafting') and locked_at < now() - p_older_than
    returning 1)
  select count(*)::int from u $$;
revoke all on function requeue_stale_runs(interval) from public, anon, authenticated;

-- a profile row is created on first sign-in
create or replace function handle_new_user() returns trigger language plpgsql security definer
set search_path = public as $$
begin
  insert into profiles (id, github_login, github_user_id, display_name, avatar_url)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'user_name', new.raw_user_meta_data->>'preferred_username', 'unknown'),
          nullif(new.raw_user_meta_data->>'provider_id','')::bigint,
          new.raw_user_meta_data->>'full_name',
          new.raw_user_meta_data->>'avatar_url');
  insert into style_profile (user_id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();
