import { beforeAll, describe, expect, it, spyOn } from 'bun:test'
import { createHmac, randomBytes } from 'node:crypto'
import { createApp } from './app.ts'
import { loadEnv } from './env.ts'

const TEST_KEY = randomBytes(32).toString('base64')
const WEBHOOK_SECRET = 'test-webhook-secret'

beforeAll(() => {
  loadEnv({
    NODE_ENV: 'test',
    PORT: '8787',
    SUPABASE_URL: 'http://127.0.0.1:54321',
    SUPABASE_ANON_KEY: 'test-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
    GITHUB_WEBHOOK_SECRET: WEBHOOK_SECRET,
    CREDENTIALS_ENCRYPTION_KEY: TEST_KEY,
    PUBLISH_DRY_RUN: '1',
    SERVER_PUBLIC_URL: 'http://127.0.0.1:8787',
    WEB_PUBLIC_URL: 'http://127.0.0.1:5173',
  })
})

describe('production public URL configuration', () => {
  it('rejects localhost callback and web redirect URLs', () => {
    const config = {
      NODE_ENV: 'production',
      SUPABASE_URL: 'https://example.supabase.co',
      SUPABASE_ANON_KEY: 'test-anon-key',
      SUPABASE_SERVICE_ROLE_KEY: 'test-service-key',
      CREDENTIALS_ENCRYPTION_KEY: TEST_KEY,
    }

    expect(() => loadEnv({ ...config, SERVER_PUBLIC_URL: 'http://localhost:8787' })).toThrow(
      'SERVER_PUBLIC_URL',
    )
    expect(() => loadEnv({ ...config, WEB_PUBLIC_URL: 'http://localhost:5173' })).toThrow(
      'WEB_PUBLIC_URL',
    )
  })
})

type TableStore = Record<string, Array<Record<string, unknown>>>

function createMockDb(initial: Partial<TableStore> = {}) {
  const store: TableStore = {
    device_codes: [],
    repos: [],
    profiles: [],
    agent_runs: [],
    drafts: [],
    posts: [],
    integrations: [],
    ...initial,
  }

  function query(table: string) {
    const rows = store[table] ?? []
    const filters: Array<(r: Record<string, unknown>) => boolean> = []
    let op: 'select' | 'insert' | 'update' | 'upsert' = 'select'
    let payload: Record<string, unknown> = {}

    const applyFilters = () => rows.filter((r) => filters.every((f) => f(r)))

    const builder = {
      select(_cols?: string) {
        return builder
      },
      insert(data: Record<string, unknown>) {
        op = 'insert'
        payload = data
        return builder
      },
      update(data: Record<string, unknown>) {
        op = 'update'
        payload = data
        return builder
      },
      upsert(data: Record<string, unknown>) {
        op = 'upsert'
        payload = data
        return builder
      },
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val)
        return builder
      },
      limit(_n: number) {
        return builder
      },
      maybeSingle() {
        return exec(true)
      },
      single() {
        return exec(true)
      },
      // biome-ignore lint/suspicious/noThenProperty: mock Supabase query builder is thenable
      then(
        resolve: (val: { data: unknown; error: { code?: string; message: string } | null }) => void,
      ) {
        resolve(exec(false))
      },
    }

    function exec(single: boolean): {
      data: unknown
      error: { code?: string; message: string } | null
    } {
      if (op === 'insert') {
        if (table === 'agent_runs' && payload.trigger !== 'manual') {
          const dup = rows.find(
            (r) =>
              r.repo_id === payload.repo_id &&
              r.sha_to === payload.sha_to &&
              r.trigger === payload.trigger,
          )
          if (dup) {
            return { data: null, error: { code: '23505', message: 'duplicate key' } }
          }
        }
        const row = { id: `id-${rows.length + 1}`, ...payload }
        rows.push(row)
        return { data: single ? row : [row], error: null }
      }

      if (op === 'update') {
        const matched = applyFilters()
        for (const r of matched) {
          Object.assign(r, payload)
        }
        return { data: single ? (matched[0] ?? null) : matched, error: null }
      }

      const matched = applyFilters()
      return { data: single ? (matched[0] ?? null) : matched, error: null }
    }

    return builder
  }

  return {
    store,
    from: query,
    storage: {
      from: () => ({
        createSignedUploadUrl: async (path: string) => ({
          data: {
            signedUrl: `https://srbmrjvxgjjzwzpqylen.supabase.co/upload/${path}`,
            token: 'tok',
          },
          error: null,
        }),
      }),
    },
  }
}

function signWebhook(body: string, secret = WEBHOOK_SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`
}

describe('Server HTTP API', () => {
  it('serves /healthz and /openapi.json', async () => {
    const db = createMockDb()
    const app = createApp({ db: db as never })

    const health = await app.request('/healthz')
    expect(health.status).toBe(200)
    expect(await health.json()).toEqual({ ok: true, version: '0.1.0', dryRun: true })

    const specRes = await app.request('/openapi.json')
    expect(specRes.status).toBe(200)
    const spec = (await specRes.json()) as { openapi: string; paths: Record<string, unknown> }
    expect(spec.openapi).toBe('3.1.0')
    expect(spec.paths['/auth/device/start']).toBeDefined()
    expect(spec.paths['/webhooks/github']).toBeDefined()
    expect(spec.paths['/integrations/bluesky']).toBeDefined()
    expect(spec.paths['/oauth/bluesky/client-metadata.json']).toBeDefined()

    const metadataRes = await app.request('/oauth/bluesky/client-metadata.json')
    expect(metadataRes.status).toBe(200)
    const metadata = (await metadataRes.json()) as { redirect_uris: string[]; client_id: string }
    expect(metadata.client_id).toBe('http://localhost')
    expect(metadata.redirect_uris).toEqual(['http://127.0.0.1:8787/integrations/bluesky/callback'])
  })

  it('serves public CLI configuration without exposing server-only credentials', async () => {
    const app = createApp({ db: createMockDb() as never })

    const response = await app.request('/get-config')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      config: {
        serverUrl: 'http://127.0.0.1:8787',
        supabaseUrl: 'http://127.0.0.1:54321',
        supabaseAnonKey: 'test-anon-key',
      },
    })
  })

  it('resolves a branch ref to a commit SHA when triggering a run without sha_to', async () => {
    const repoId = '00000000-0000-4000-8000-000000000001'
    const resolvedSha = 'a'.repeat(40)
    const db = createMockDb({
      repos: [
        {
          id: repoId,
          user_id: 'user-1',
          full_name: 'owner/repo',
          default_branch: 'main',
          installation_id: 123,
        },
      ],
    })
    const app = createApp({
      db: db as never,
      github: {
        getCommitSha: async (_installationId: number, _fullName: string, ref: string) => {
          expect(ref).toBe('main')
          return resolvedSha
        },
        getCommitsInRange: async () => [],
      } as never,
      verifyToken: async () => ({ id: 'user-1' }),
    })

    const res = await app.request('/runs/trigger', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer test-token',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ repo_id: repoId, branch: 'main' }),
    })

    expect(res.status).toBe(201)
    expect(db.store.agent_runs?.[0]?.sha_to).toBe(resolvedSha)
  })

  it('reports Hashnode HTML responses as an upstream error with safe diagnostics', async () => {
    const db = createMockDb()
    const errorLog = spyOn(console, 'error').mockImplementation(() => {})
    const app = createApp({
      db: db as never,
      verifyToken: async () => ({ id: 'user-1' }),
      fetchImpl: Object.assign(
        async (..._args: Parameters<typeof fetch>) =>
          new Response('<html>Bad Gateway</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          }),
        { preconnect: fetch.preconnect },
      ),
    })

    try {
      const res = await app.request('/integrations/hashnode/key', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ api_key: 'secret-hashnode-key' }),
      })

      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({
        error: {
          code: 'UPSTREAM_ERROR',
          message: 'Hashnode returned a non-JSON response (HTTP 200, text/html)',
        },
      })
      expect(errorLog).toHaveBeenCalledTimes(1)
      expect(String(errorLog.mock.calls[0]?.[0])).toContain(
        'integration_validation_invalid_response',
      )
      expect(String(errorLog.mock.calls[0]?.[0])).toContain('"contentType":"text/html"')
      expect(String(errorLog.mock.calls[0]?.[0])).not.toContain('secret-hashnode-key')
      expect(db.store.integrations).toHaveLength(0)
    } finally {
      errorLog.mockRestore()
    }
  })

  it('surfaces Hashnode API redirects as an upstream access issue', async () => {
    const redirectLocation = 'https://hashnode.com/announcements/graphql-api'
    const warnLog = spyOn(console, 'warn').mockImplementation(() => {})
    let redirectMode: RequestInit['redirect']
    const app = createApp({
      db: createMockDb() as never,
      verifyToken: async () => ({ id: 'user-1' }),
      fetchImpl: Object.assign(
        async (_input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
          redirectMode = init?.redirect
          return new Response(null, {
            status: 301,
            headers: { location: redirectLocation },
          })
        },
        { preconnect: fetch.preconnect },
      ),
    })

    try {
      const res = await app.request('/integrations/hashnode/key', {
        method: 'PUT',
        headers: {
          Authorization: 'Bearer test-token',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ api_key: 'secret-hashnode-key' }),
      })

      expect(redirectMode).toBe('manual')
      expect(res.status).toBe(502)
      expect(await res.json()).toEqual({
        error: {
          code: 'UPSTREAM_REDIRECT',
          message: `Hashnode redirected its GraphQL API request to ${redirectLocation}. Check Hashnode publication API access.`,
        },
      })
      expect(String(warnLog.mock.calls[0]?.[0])).toContain(
        'integration_validation_upstream_redirect',
      )
      expect(String(warnLog.mock.calls[0]?.[0])).toContain(redirectLocation)
    } finally {
      warnLog.mockRestore()
    }
  })

  it('validates GitHub webhook signatures and routes push events by mode/tag/paused', async () => {
    const db = createMockDb({
      repos: [
        { id: 'repo-tag', user_id: 'u1', github_repo_id: 101, mode: 'tag', paused: false },
        { id: 'repo-auto', user_id: 'u1', github_repo_id: 102, mode: 'auto', paused: false },
        { id: 'repo-paused', user_id: 'u1', github_repo_id: 103, mode: 'auto', paused: true },
      ],
      profiles: [{ id: 'u1', default_platforms: ['x'] }],
    })
    const app = createApp({ db: db as never })

    // 1. Invalid signature -> 401
    const badRes = await app.request('/webhooks/github', {
      method: 'POST',
      headers: { 'x-github-event': 'push', 'x-hub-signature-256': 'sha256=deadbeef' },
      body: JSON.stringify({}),
    })
    expect(badRes.status).toBe(401)

    const sendPush = async (
      repoId: number,
      sha: string,
      message: string,
      ref = 'refs/heads/main',
    ) => {
      const body = JSON.stringify({
        ref,
        before: '0000000000000000000000000000000000000000',
        after: sha,
        repository: { id: repoId },
        commits: [{ message }],
      })
      return app.request('/webhooks/github', {
        method: 'POST',
        headers: {
          'x-github-event': 'push',
          'x-hub-signature-256': signWebhook(body),
          'content-type': 'application/json',
        },
        body,
      })
    }

    // 2. Tag repo + untagged -> ignored
    await sendPush(101, 'sha1', 'chore: normal commit')
    expect(db.store.agent_runs?.length).toBe(0)

    // 3. Tag repo + [post] -> tag run
    await sendPush(101, 'sha2', 'feat: cool feature [post]')
    expect(db.store.agent_runs?.length).toBe(1)
    expect(db.store.agent_runs?.[0]?.trigger).toBe('tag')

    // 4. Auto repo + untagged -> auto run
    await sendPush(102, 'sha3', 'fix: subtle race condition')
    expect(db.store.agent_runs?.length).toBe(2)
    expect(db.store.agent_runs?.[1]?.trigger).toBe('auto')

    // 5. Paused repo + [post] -> ignored
    await sendPush(103, 'sha4', 'feat: ignored [post]')
    expect(db.store.agent_runs?.length).toBe(2)

    // 6. Duplicate sha_to + trigger -> idempotent 200, no second row
    const dupRes = await sendPush(101, 'sha2', 'feat: cool feature [post]')
    expect(dupRes.status).toBe(200)
    expect(db.store.agent_runs?.length).toBe(2)
  })

  it('handles device flow start, approve, single-use poll, and expiry', async () => {
    const db = createMockDb()
    const app = createApp({
      db: db as never,
      verifyToken: async (tok) => (tok === 'valid-jwt' ? { id: 'user-1' } : null),
    })

    const startRes = await app.request('/auth/device/start', { method: 'POST' })
    expect(startRes.status).toBe(200)
    const start = (await startRes.json()) as { device_code: string; user_code: string }
    expect(start.device_code.length).toBe(64)
    expect(start.user_code.length).toBe(8)

    // Pending before approval
    const poll1 = await app.request('/auth/device/poll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device_code: start.device_code }),
    })
    expect(await poll1.json()).toEqual({ status: 'pending' })

    // Approve
    const appRes = await app.request('/auth/device/approve', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-jwt',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ user_code: start.user_code, refresh_token: 'rt-secret-123' }),
    })
    expect(appRes.status).toBe(200)

    // First poll returns token
    const poll2 = await app.request('/auth/device/poll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device_code: start.device_code }),
    })
    expect(await poll2.json()).toEqual({ status: 'approved', refresh_token: 'rt-secret-123' })

    // Second poll is single-use -> expired
    const poll3 = await app.request('/auth/device/poll', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ device_code: start.device_code }),
    })
    expect(await poll3.json()).toEqual({ status: 'expired' })
  })

  it('blocks draft approval with 422 when final_content contains a secret', async () => {
    const db = createMockDb({
      drafts: [
        {
          id: 'draft-1',
          user_id: 'user-1',
          platform: 'x',
          status: 'draft',
          original_content: 'clean',
          final_content: 'Oops leaked ghp_1234567890abcdef1234567890abcdef1234',
        },
      ],
    })
    const app = createApp({
      db: db as never,
      verifyToken: async () => ({ id: 'user-1' }),
    })

    const res = await app.request('/drafts/draft-1/approve', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok' },
    })
    expect(res.status).toBe(422)
    const body = (await res.json()) as { error: { code: string; message: string } }
    expect(body.error.code).toBe('SECRET_DETECTED')
    expect(body.error.message).toContain('GITHUB_TOKEN')
    expect(body.error.message).not.toContain('ghp_')
  })
})
