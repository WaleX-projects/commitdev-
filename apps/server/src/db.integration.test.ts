import { describe, expect, it } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { executeAgentRun } from './agent/runner.ts'
import { loadEnv } from './env.ts'
import { publishApprovedDraft } from './publishers/index.ts'
import { AgentWorker } from './worker.ts'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'https://srbmrjvxgjjzwzpqylen.supabase.co'
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? ''
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''

const shouldRun = Boolean(SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY)

describe.skipIf(!shouldRun)('Supabase DB, RLS, RPC & Concurrency', () => {
  const service = shouldRun
    ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { autoRefreshToken: false, persistSession: false },
      })
    : (null as never)

  async function createTestUser(login: string) {
    const email = `${login}-${randomUUID().slice(0, 8)}@example.com`
    const password = 'TestPassword123!'
    const { data, error } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { user_name: login },
    })
    if (error || !data.user) throw new Error(error?.message ?? 'createUser failed')

    const client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: signIn, error: signInErr } = await client.auth.signInWithPassword({
      email,
      password,
    })
    if (signInErr || !signIn.session) throw new Error(signInErr?.message ?? 'signIn failed')

    const authed = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: `Bearer ${signIn.session.access_token}` } },
    })
    return { user: data.user, client: authed, session: signIn.session }
  }

  it('enforces RLS isolation, column restrictions, and status guards', async () => {
    const userA = await createTestUser('alice')
    const userB = await createTestUser('bob')

    // User A links a repo
    const { data: repoA, error: repoErr } = await userA.client
      .from('repos')
      .insert({
        user_id: userA.user.id,
        github_repo_id: Math.floor(Math.random() * 1_000_000_000),
        full_name: 'alice/app',
      })
      .select('*')
      .single()
    expect(repoErr).toBeNull()
    expect(repoA).toBeTruthy()

    // User B cannot read User A's repo
    const { data: bRepos } = await userB.client.from('repos').select('*').eq('id', repoA.id)
    expect(bRepos).toEqual([])

    // Client cannot insert agent_runs with status != 'queued'
    const { error: badRunErr } = await userA.client.from('agent_runs').insert({
      user_id: userA.user.id,
      repo_id: repoA.id,
      trigger: 'tag',
      sha_to: 'abc1234',
      status: 'ready',
    })
    expect(badRunErr).not.toBeNull()

    // Valid queued run insert
    const { data: runA, error: goodRunErr } = await userA.client
      .from('agent_runs')
      .insert({
        user_id: userA.user.id,
        repo_id: repoA.id,
        trigger: 'tag',
        sha_to: 'sha_unique_1',
        status: 'queued',
      })
      .select('*')
      .single()
    expect(goodRunErr).toBeNull()

    // Duplicate (repo_id, sha_to, trigger) is rejected
    const { error: dupErr } = await userA.client.from('agent_runs').insert({
      user_id: userA.user.id,
      repo_id: repoA.id,
      trigger: 'tag',
      sha_to: 'sha_unique_1',
      status: 'queued',
    })
    expect(dupErr?.code).toBe('23505')

    // Insert draft via service role and verify client cannot set status='approved' or 'published'
    const { data: draftA } = await service
      .from('drafts')
      .insert({
        run_id: runA.id,
        user_id: userA.user.id,
        repo_id: repoA.id,
        platform: 'x',
        original_content: 'hello',
        final_content: 'hello',
      })
      .select('*')
      .single()

    const { error: approveErr } = await userA.client
      .from('drafts')
      .update({ status: 'approved' })
      .eq('id', draftA.id)
    expect(approveErr).not.toBeNull()

    // User B cannot see User A's draft
    const { data: bDrafts } = await userB.client.from('drafts').select('*').eq('id', draftA.id)
    expect(bDrafts).toEqual([])

    // Client cannot read integrations.credentials_encrypted
    await service.from('integrations').insert({
      user_id: userA.user.id,
      platform: 'x',
      credentials_encrypted: 'super-secret-ciphertext',
    })
    const { error: credErr } = await userA.client
      .from('integrations')
      .select('credentials_encrypted')
    expect(credErr).not.toBeNull()

    const { data: metaRows, error: metaErr } = await userA.client
      .from('integrations')
      .select('id, platform, status')
    expect(metaErr).toBeNull()
    expect(metaRows?.length).toBe(1)

    await service.auth.admin.deleteUser(userA.user.id)
    await service.auth.admin.deleteUser(userB.user.id)
  })

  it('claim_next_run never returns the same run to two concurrent callers', async () => {
    const user = await createTestUser('concurrency')
    const { data: repo } = await service
      .from('repos')
      .insert({
        user_id: user.user.id,
        github_repo_id: Math.floor(Math.random() * 1_000_000_000),
        full_name: 'conc/app',
      })
      .select('id')
      .single()

    const { data: run } = await service
      .from('agent_runs')
      .insert({
        user_id: user.user.id,
        repo_id: repo!.id,
        trigger: 'manual',
        sha_to: `sha-${randomUUID().slice(0, 8)}`,
        status: 'queued',
      })
      .select('id')
      .single()

    const [c1, c2] = await Promise.all([
      service.rpc('claim_next_run', { p_worker: 'w1' }),
      service.rpc('claim_next_run', { p_worker: 'w2' }),
    ])

    const claimed = [...(c1.data ?? []), ...(c2.data ?? [])].filter(
      (r: { id: string }) => r.id === run!.id,
    )
    expect(claimed.length).toBe(1)

    await service.auth.admin.deleteUser(user.user.id)
  })

  it('refuses auto-publish for is_suggestion drafts and deduplicates concurrent publishApprovedDraft', async () => {
    loadEnv({
      NODE_ENV: 'test',
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY,
      CREDENTIALS_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      PUBLISH_DRY_RUN: '1',
    })

    const user = await createTestUser('autopub')
    await service.from('profiles').update({ auto_publish: true }).eq('id', user.user.id)

    const { data: repo } = await service
      .from('repos')
      .insert({
        user_id: user.user.id,
        github_repo_id: Math.floor(Math.random() * 1_000_000_000),
        full_name: 'auto/app',
        installation_id: 1,
        mode: 'auto',
      })
      .select('id')
      .single()

    const { data: run } = await service
      .from('agent_runs')
      .insert({
        user_id: user.user.id,
        repo_id: repo!.id,
        trigger: 'auto',
        sha_to: 'sha-auto-1',
        platforms: ['x'],
        status: 'investigating',
      })
      .select('id')
      .single()

    const fakeLlm = {
      createMessage: async () => ({
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use' as const,
            id: 't1',
            name: 'submit_drafts',
            input: { drafts: [{ platform: 'x', content: 'Suggested post from auto mode.' }] },
          },
        ],
      }),
    }

    await executeAgentRun(run!.id, {
      db: service,
      llm: fakeLlm,
      github: {} as never,
    })

    const { data: drafts } = await service.from('drafts').select('*').eq('run_id', run!.id)

    expect(drafts?.length).toBe(1)
    expect(drafts?.[0]?.is_suggestion).toBe(true)
    expect(drafts?.[0]?.status).toBe('draft') // NOT auto-published!

    // Approve and call publishApprovedDraft twice concurrently
    await service.from('drafts').update({ status: 'approved' }).eq('id', drafts![0].id)
    const [r1, r2] = await Promise.all([
      publishApprovedDraft(drafts![0].id),
      publishApprovedDraft(drafts![0].id),
    ])
    expect([r1.published, r2.published].filter(Boolean).length).toBe(1)

    const { data: posts } = await service.from('posts').select('*').eq('draft_id', drafts![0].id)
    expect(posts?.length).toBe(1)

    // Scheduler publishes due drafts once
    const { data: schedDraft } = await service
      .from('drafts')
      .insert({
        run_id: run!.id,
        user_id: user.user.id,
        repo_id: repo!.id,
        platform: 'x',
        original_content: 'scheduled',
        final_content: 'scheduled',
        status: 'approved',
        scheduled_at: new Date(Date.now() - 1000).toISOString(),
      })
      .select('id')
      .single()

    const worker = new AgentWorker({ llm: fakeLlm })
    await worker.tickScheduler()
    const { data: schedPosts } = await service
      .from('posts')
      .select('*')
      .eq('draft_id', schedDraft!.id)
    expect(schedPosts?.length).toBe(1)

    await service.auth.admin.deleteUser(user.user.id)
  })
})
