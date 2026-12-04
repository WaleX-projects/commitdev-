-- pgTAP-free SQL verification suite for RLS, column grants, constraints, and RPCs.
begin;

-- 1. Create two users (fires handle_new_user trigger)
insert into auth.users (id, email, raw_user_meta_data)
values
  ('11111111-1111-1111-1111-111111111111', 'alice@example.com', '{"user_name":"alice"}'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.com', '{"user_name":"bob"}');

do $$
begin
  assert (select count(*) from public.profiles where id in ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222')) = 2,
    'handle_new_user did not create profiles';
  assert (select count(*) from public.style_profile where user_id in ('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222')) = 2,
    'handle_new_user did not create style_profile';
end $$;

-- 2. Seed data as service role / postgres
insert into public.repos (id, user_id, github_repo_id, full_name)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 1001, 'alice/repo');

insert into public.agent_runs (id, user_id, repo_id, trigger, sha_to, status)
values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tag', 'sha1234', 'queued');

insert into public.drafts (id, run_id, user_id, repo_id, platform, original_content, final_content)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'x', 'orig', 'orig');

insert into public.integrations (user_id, platform, credentials_encrypted)
values ('11111111-1111-1111-1111-111111111111', 'x', 'secret-ciphertext');

-- 3. Test claim_next_run and requeue_stale_runs as postgres
do $$
declare
  v_run public.agent_runs;
  v_requeued int;
begin
  select * into v_run from public.claim_next_run('worker-test');
  assert v_run.id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'claim_next_run failed';
  assert v_run.status = 'investigating', 'claim_next_run did not set investigating';

  update public.agent_runs set locked_at = now() - interval '20 minutes' where id = v_run.id;
  select public.requeue_stale_runs('10 minutes') into v_requeued;
  assert v_requeued = 1, 'requeue_stale_runs did not requeue stale run';
end $$;

-- 4. Test User B (Bob) isolation via RLS
set local role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

do $$
begin
  assert (select count(*) from public.repos where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') = 0, 'Bob read Alice repo';
  assert (select count(*) from public.agent_runs where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb') = 0, 'Bob read Alice run';
  assert (select count(*) from public.drafts where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc') = 0, 'Bob read Alice draft';
  assert (select count(*) from public.integrations) = 0, 'Bob read Alice integration';
end $$;

-- 5. Test User A (Alice) column-level restrictions and status guards
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

do $$
begin
  -- Cannot read credentials_encrypted
  begin
    perform credentials_encrypted from public.integrations;
    raise exception 'Expected permission denied on credentials_encrypted';
  exception when insufficient_privilege then
    null;
  end;

  -- Cannot insert agent_runs with status != queued
  begin
    insert into public.agent_runs (user_id, repo_id, trigger, sha_to, status)
    values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tag', 'sha9999', 'ready');
    raise exception 'Expected RLS violation inserting non-queued run';
  exception when insufficient_privilege then
    null;
  end;

  -- Cannot set drafts.status = approved
  begin
    update public.drafts set status = 'approved' where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
    raise exception 'Expected RLS violation approving draft directly';
  exception when insufficient_privilege then
    null;
  end;

  -- Duplicate (repo_id, sha_to, trigger) rejected
  begin
    insert into public.agent_runs (user_id, repo_id, trigger, sha_to, status)
    values ('11111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'tag', 'sha1234', 'queued');
    raise exception 'Expected unique_violation on duplicate run';
  exception when unique_violation then
    null;
  end;
end $$;

rollback;
