import { describe, expect, it } from 'bun:test'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'
import { executeAgentRun } from './agent/runner.ts'
import { createApp } from './app.ts'
import { loadEnv } from './env.ts'

const SUPABASE_URL = process.env.SUPABASE_URL ?? 'https://srbmrjvxgjjzwzpqylen.supabase.co'
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY ?? ''
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? ''
const shouldRun = Boolean(SUPABASE_ANON_KEY && SUPABASE_SERVICE_ROLE_KEY)

describe.skipIf(!shouldRun)('End-to-end dry run', () => {
  it('runs hook push -> agent question -> answer -> edit -> approve -> post', async () => {
    loadEnv({
      NODE_ENV: 'test',
      SUPABASE_URL,
      SUPABASE_ANON_KEY,
      SUPABASE_SERVICE_ROLE_KEY,
      CREDENTIALS_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
      PUBLISH_DRY_RUN: '1',
    })

    const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const email = `e2e-${randomUUID().slice(0, 8)}@example.com`
    const password = 'TestPassword123!'
    const { data: created } = await service.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { user_name: 'e2euser' },
    })
    const userId = created.user!.id

    const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    })
    const { data: signIn } = await anon.auth.signInWithPassword({ email, password })
    const accessToken = signIn.session!.access_token
    const refreshToken = signIn.session!.refresh_token

    const { data: repo } = await service
      .from('repos')
      .insert({
        user_id: userId,
        github_repo_id: Math.floor(Math.random() * 1_000_000_000),
        full_name: 'e2e/demo',
        installation_id: 1,
        mode: 'tag',
      })
      .select('id')
      .single()

    // Create a temp git repo + CLI config/session and invoke `hook push`
    const tempHome = mkdtempSync(join(tmpdir(), 'cdv-e2e-home-'))
    const tempRepo = mkdtempSync(join(tmpdir(), 'cdv-e2e-repo-'))
    try {
      const cfgDir = join(tempHome, '.config', 'commitdev')
      Bun.spawnSync(['mkdir', '-p', cfgDir])
      writeFileSync(
        join(cfgDir, 'session.json'),
        JSON.stringify({ refresh_token: refreshToken, access_token: accessToken, user_id: userId }),
      )

      const git = (args: string[]) => {
        const p = Bun.spawnSync(['git', ...args], { cwd: tempRepo, stdout: 'pipe', stderr: 'pipe' })
        return new TextDecoder().decode(p.stdout).trim()
      }
      git(['init', '-b', 'main'])
      git(['config', 'user.email', 'e2e@example.com'])
      git(['config', 'user.name', 'E2E'])
      git(['remote', 'add', 'origin', 'https://github.com/e2e/demo.git'])
      writeFileSync(join(tempRepo, 'index.ts'), 'export const x = 1\n')
      git(['add', '.'])
      git(['commit', '-m', 'feat: launch e2e test [post] [x]'])
      const sha = git(['rev-parse', 'HEAD'])

      // Run cdv hook push (will timeout/exit cleanly or we race it after run is inserted)
      const cliEntry = join(process.cwd(), 'apps/cli/src/index.ts')
      const hookProc = Bun.spawn(
        ['bun', cliEntry, 'hook', 'push', '--local-sha', sha, '--ref', 'refs/heads/main'],
        {
          cwd: tempRepo,
          env: {
            ...process.env,
            HOME: tempHome,
            CDV_SUPABASE_URL: SUPABASE_URL,
            CDV_SUPABASE_ANON_KEY: SUPABASE_ANON_KEY,
          },
          stdout: 'pipe',
          stderr: 'pipe',
        },
      )

      // Poll until agent_runs row appears
      let runRow: { id: string } | null = null
      for (let i = 0; i < 30; i++) {
        const { data } = await service
          .from('agent_runs')
          .select('id')
          .eq('repo_id', repo!.id)
          .eq('sha_to', sha)
          .maybeSingle()
        if (data) {
          runRow = data
          break
        }
        await Bun.sleep(200)
      }
      expect(runRow).not.toBeNull()

      // Drive agent run with a fake LLM that asks 1 question and submits 1 draft
      let turn = 0
      const fakeLlm = {
        createMessage: async () => {
          turn += 1
          if (turn === 1) {
            return {
              stopReason: 'tool_use',
              content: [
                {
                  type: 'tool_use' as const,
                  id: 'q1',
                  name: 'ask_user',
                  input: { question: 'What metric improved?' },
                },
              ],
            }
          }
          return {
            stopReason: 'tool_use',
            content: [
              {
                type: 'tool_use' as const,
                id: 's1',
                name: 'submit_drafts',
                input: { drafts: [{ platform: 'x', content: 'Shipped E2E testing today!' }] },
              },
            ],
          }
        },
      }

      const runPromise = executeAgentRun(runRow!.id, {
        db: service,
        llm: fakeLlm,
        github: {} as never,
        questionPollMs: 50,
      })

      // Answer the question once it appears
      for (let i = 0; i < 40; i++) {
        const { data: q } = await service
          .from('agent_questions')
          .select('id')
          .eq('run_id', runRow!.id)
          .eq('status', 'pending')
          .maybeSingle()
        if (q) {
          await service
            .from('agent_questions')
            .update({ status: 'answered', answer: '2x faster builds' })
            .eq('id', q.id)
          break
        }
        await Bun.sleep(50)
      }

      await runPromise
      hookProc.kill()

      // Edit draft and approve via HTTP API
      const { data: draft } = await service
        .from('drafts')
        .select('id')
        .eq('run_id', runRow!.id)
        .single()

      await service
        .from('drafts')
        .update({ final_content: 'Shipped E2E testing today — 2x faster builds!' })
        .eq('id', draft!.id)

      const app = createApp({ db: service })
      const approveRes = await app.request(`/drafts/${draft!.id}/approve`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      })
      expect(approveRes.status).toBe(200)

      const { data: post } = await service
        .from('posts')
        .select('*')
        .eq('draft_id', draft!.id)
        .single()
      expect(post?.url).toBe(`dry-run://x/${draft!.id}`)
    } finally {
      rmSync(tempHome, { recursive: true, force: true })
      rmSync(tempRepo, { recursive: true, force: true })
      await service.auth.admin.deleteUser(userId)
    }
  })
})
