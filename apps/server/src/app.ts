import { createHash, randomBytes, randomUUID } from 'node:crypto'
import {
  ComposeDraftRequestSchema,
  DeviceApproveRequestSchema,
  DevicePollRequestSchema,
  LinkRepoRequestSchema,
  MAX_IMAGE_BYTES,
  MediaUploadUrlRequestSchema,
  MIME_TO_EXT,
  type Platform,
  PutIntegrationKeyRequestSchema,
  parseCommitTags,
  RegenerateDraftRequestSchema,
  resolvePlatforms,
  TriggerRunRequestSchema,
} from '@commitdev/shared'
import { type Context, Hono } from 'hono'
import { cors } from 'hono/cors'
import { BedrockLlmClient, type LlmClient } from './agent/llm.ts'
import {
  polishDraftWithLlm,
  regenerateDraftWithLlm,
  updateStyleProfileFromEdit,
} from './agent/runner.ts'
import {
  getBlueskyClientMetadata,
  getBlueskyOAuthClient,
  linkBlueskyOAuthSession,
} from './bluesky-oauth.ts'
import {
  decryptSecret,
  encryptSecret,
  generateDeviceCode,
  generateUserCode,
  signHmacState,
  verifyGitHubSignature,
  verifyHmacState,
} from './crypto.ts'
import { getServiceSupabase, type ServiceSupabase, verifySupabaseBearer } from './db.ts'
import { getEnv } from './env.ts'
import { GitHubClient } from './github/client.ts'
import { logger } from './logger.ts'
import { buildOpenApiSpec } from './openapi.ts'
import { publishApprovedDraft } from './publishers/index.ts'
import { deviceStartLimiter, userApiLimiter } from './rate-limit.ts'
import { scanSecrets } from './safety/secrets.ts'

export interface AppDependencies {
  db?: ServiceSupabase
  github?: GitHubClient
  llm?: LlmClient
  fetchImpl?: typeof fetch
  verifyToken?: (token: string) => Promise<{ id: string; email?: string } | null>
}

interface AppVariables {
  requestId: string
  userId: string
}

function errorJson(code: string, message: string) {
  return { error: { code, message } }
}

export function createApp(deps: AppDependencies = {}) {
  const env = getEnv()
  const db = deps.db ?? getServiceSupabase()
  const github = deps.github ?? new GitHubClient()
  const fetchImpl = deps.fetchImpl ?? fetch
  const verifyToken = deps.verifyToken ?? verifySupabaseBearer
  const getLlm = () => deps.llm ?? new BedrockLlmClient()

  const app = new Hono<{ Variables: AppVariables }>()

  const allowedOrigins = new Set<string>([env.WEB_PUBLIC_URL])
  if (env.NODE_ENV !== 'production') {
    allowedOrigins.add('http://localhost:5173')
  }

  app.use(
    '*',
    cors({
      origin: (origin) => (allowedOrigins.has(origin) ? origin : env.WEB_PUBLIC_URL),
      allowHeaders: ['Authorization', 'Content-Type'],
      allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    }),
  )

  app.use('*', async (c, next) => {
    const requestId = c.req.header('x-request-id') ?? randomUUID()
    c.set('requestId', requestId)
    const start = Date.now()
    await next()
    c.header('X-Request-Id', requestId)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    c.header('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'")
    logger.info('http_request', {
      requestId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - start,
    })
  })

  app.onError((err, c) => {
    const requestId = c.get('requestId')
    logger.error('unhandled_error', {
      requestId,
      error: err.message,
    })
    return c.json(errorJson('INTERNAL_ERROR', 'Internal server error'), 500)
  })

  const requireAuth = async (
    c: Context<{ Variables: AppVariables }>,
    next: () => Promise<void>,
  ) => {
    const auth = c.req.header('authorization')
    if (!auth?.startsWith('Bearer ')) {
      return c.json(errorJson('UNAUTHORIZED', 'Missing Bearer token'), 401)
    }
    const token = auth.slice('Bearer '.length).trim()
    const user = await verifyToken(token)
    if (!user) {
      return c.json(errorJson('UNAUTHORIZED', 'Invalid or expired access token'), 401)
    }
    if (!userApiLimiter.allow(user.id)) {
      return c.json(errorJson('RATE_LIMITED', 'Too many requests'), 429)
    }
    c.set('userId', user.id)
    await next()
  }

  app.get('/healthz', (c) => {
    return c.json({
      ok: true,
      version: '0.1.0',
      dryRun: env.PUBLISH_DRY_RUN === '1',
    })
  })

  app.get('/openapi.json', (c) => {
    return c.json(buildOpenApiSpec(env.SERVER_PUBLIC_URL))
  })

  app.post('/auth/device/start', async (c) => {
    const ip = c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
    if (!deviceStartLimiter.allow(ip)) {
      return c.json(errorJson('RATE_LIMITED', 'Too many device code requests'), 429)
    }

    const deviceCode = generateDeviceCode()
    const userCode = generateUserCode(8)
    const expiresIn = 900
    const expiresAt = new Date(Date.now() + expiresIn * 1000).toISOString()

    const { error } = await db.from('device_codes').insert({
      device_code: deviceCode,
      user_code: userCode,
      status: 'pending',
      expires_at: expiresAt,
    })

    if (error) {
      return c.json(errorJson('DB_ERROR', error.message), 500)
    }

    return c.json({
      device_code: deviceCode,
      user_code: userCode,
      verification_url: `${env.WEB_PUBLIC_URL.replace(/\/$/, '')}/device`,
      interval: 3,
      expires_in: expiresIn,
    })
  })

  app.post('/auth/device/poll', async (c) => {
    const body = await c.req.json().catch(() => null)
    const parsed = DevicePollRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    const { data: row, error } = await db
      .from('device_codes')
      .select('*')
      .eq('device_code', parsed.data.device_code)
      .maybeSingle()

    if (error) return c.json(errorJson('DB_ERROR', error.message), 500)
    if (!row) return c.json(errorJson('NOT_FOUND', 'Unknown device code'), 404)

    if (row.status === 'expired' || row.status === 'consumed') {
      return c.json({ status: 'expired' as const })
    }

    if (Date.parse(row.expires_at as string) <= Date.now()) {
      await db.from('device_codes').update({ status: 'expired' }).eq('device_code', row.device_code)
      return c.json({ status: 'expired' as const })
    }

    if (row.status === 'pending') {
      return c.json({ status: 'pending' as const })
    }

    if (row.status === 'approved' && row.session_encrypted) {
      const encryptedSession = row.session_encrypted as string
      // Atomic single-use consume
      const { data: consumed } = await db
        .from('device_codes')
        .update({ status: 'consumed', session_encrypted: null })
        .eq('device_code', row.device_code)
        .eq('status', 'approved')
        .select('device_code')
        .maybeSingle()

      if (!consumed) {
        return c.json({ status: 'expired' as const })
      }

      const refreshToken = decryptSecret(encryptedSession, env.CREDENTIALS_ENCRYPTION_KEY)
      return c.json({ status: 'approved' as const, refresh_token: refreshToken })
    }

    return c.json({ status: 'expired' as const })
  })

  app.post('/auth/device/approve', requireAuth, async (c) => {
    const body = await c.req.json().catch(() => null)
    const parsed = DeviceApproveRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    const userId = c.get('userId')
    const code = parsed.data.user_code.trim().toUpperCase()
    const { data: row } = await db
      .from('device_codes')
      .select('*')
      .eq('user_code', code)
      .maybeSingle()

    if (!row) {
      return c.json(errorJson('NOT_FOUND', 'User code not found'), 404)
    }
    if (row.status !== 'pending' || Date.parse(row.expires_at as string) <= Date.now()) {
      return c.json(errorJson('EXPIRED', 'Device code is no longer valid'), 400)
    }

    const encrypted = encryptSecret(parsed.data.refresh_token, env.CREDENTIALS_ENCRYPTION_KEY)
    const { error } = await db
      .from('device_codes')
      .update({
        status: 'approved',
        user_id: userId,
        session_encrypted: encrypted,
      })
      .eq('device_code', row.device_code)
      .eq('status', 'pending')

    if (error) {
      return c.json(errorJson('DB_ERROR', error.message), 500)
    }
    return c.json({ ok: true as const })
  })

  async function listAccessibleGitHubRepos(userId: string) {
    const { data: profile } = await db
      .from('profiles')
      .select('github_login')
      .eq('id', userId)
      .maybeSingle()

    if (!profile?.github_login) {
      return []
    }
    const installationIds = await github.listAppInstallationsForAccount(
      profile.github_login as string,
    )
    const allRepos = []
    for (const instId of installationIds) {
      const repos = await github.listInstallationRepos(instId)
      allRepos.push(...repos)
    }
    return allRepos
  }

  app.get('/github/repos', requireAuth, async (c) => {
    const userId = c.get('userId')
    const repos = await listAccessibleGitHubRepos(userId)
    return c.json({ repos })
  })

  app.post('/repos/link', requireAuth, async (c) => {
    const body = await c.req.json().catch(() => null)
    const parsed = LinkRepoRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    const userId = c.get('userId')
    const accessible = await listAccessibleGitHubRepos(userId)
    const match = accessible.find((r) =>
      parsed.data.github_repo_id !== undefined
        ? r.github_repo_id === parsed.data.github_repo_id
        : r.full_name.toLowerCase() === parsed.data.full_name?.toLowerCase(),
    )

    if (!match) {
      return c.json(
        errorJson('REPO_NOT_ACCESSIBLE', 'Repository not found in your GitHub App installation'),
        404,
      )
    }

    const { data: repo, error } = await db
      .from('repos')
      .upsert(
        {
          user_id: userId,
          github_repo_id: match.github_repo_id,
          full_name: match.full_name,
          default_branch: match.default_branch,
          is_private: match.is_private,
          installation_id: match.installation_id,
        },
        { onConflict: 'user_id,github_repo_id' },
      )
      .select('*')
      .single()

    if (error || !repo) {
      return c.json(errorJson('DB_ERROR', error?.message ?? 'Failed to link repo'), 500)
    }
    return c.json({ repo })
  })

  app.post('/runs/trigger', requireAuth, async (c) => {
    const body = await c.req.json().catch(() => null)
    const parsed = TriggerRunRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    const userId = c.get('userId')
    const { data: repo } = await db
      .from('repos')
      .select('*')
      .eq('id', parsed.data.repo_id)
      .eq('user_id', userId)
      .maybeSingle()

    if (!repo) {
      return c.json(errorJson('NOT_FOUND', 'Repository not found'), 404)
    }

    const requestedRef = parsed.data.sha_to ?? parsed.data.branch ?? (repo.default_branch as string)
    let shaTo = requestedRef
    if (!/^[a-f0-9]{7,64}$/i.test(requestedRef)) {
      if (!repo.installation_id) {
        return c.json(
          errorJson('GITHUB_APP_NOT_INSTALLED', 'Install the GitHub App to resolve branch names'),
          422,
        )
      }
      shaTo = await github.getCommitSha(
        Number(repo.installation_id),
        repo.full_name as string,
        requestedRef,
      )
    }

    const { data: profile } = await db
      .from('profiles')
      .select('default_platforms')
      .eq('id', userId)
      .maybeSingle()

    const platforms = resolvePlatforms(
      parsed.data.platforms ?? [],
      (profile?.default_platforms as Platform[]) ?? ['linkedin'],
    )

    const sortedPlatforms = [...platforms].sort()
    const forceRerun = Boolean((parsed.data as { force?: boolean }).force)

    // Checkpoint: return existing in-flight or completed run for this exact commit + platform set
    const { data: existingRuns } = await db
      .from('agent_runs')
      .select('id, status, repo_id, sha_to, platforms, created_at')
      .eq('repo_id', repo.id)
      .eq('user_id', userId)
      .eq('sha_to', shaTo)
      .in('status', ['queued', 'investigating', 'drafting', 'ready'])
      .order('created_at', { ascending: false })
      .limit(5)

    const matchingRun = (existingRuns ?? []).find((r) => {
      const existingPlatforms = [...((r.platforms as string[]) ?? [])].sort()
      return (
        existingPlatforms.length === sortedPlatforms.length &&
        existingPlatforms.every((p, idx) => p === sortedPlatforms[idx])
      )
    })

    if (matchingRun && !forceRerun) {
      return c.json(
        {
          run: matchingRun,
          skipped: true,
          reason:
            matchingRun.status === 'ready'
              ? 'Already generated drafts for this latest commit'
              : 'A run for this commit is already in progress',
        },
        200,
      )
    }

    let commitMessages: string[] = []
    if (repo.installation_id) {
      const commits = await github.getCommitsInRange(
        Number(repo.installation_id),
        repo.full_name as string,
        parsed.data.sha_from ?? null,
        shaTo,
        repo.default_branch as string,
      )
      commitMessages = commits.map((cm) => cm.message)
    }

    const { data: run, error } = await db
      .from('agent_runs')
      .insert({
        user_id: userId,
        repo_id: repo.id,
        trigger: 'manual',
        sha_from: parsed.data.sha_from ?? null,
        sha_to: shaTo,
        branch: parsed.data.branch ?? repo.default_branch,
        commit_messages: commitMessages,
        platforms,
        status: 'queued',
      })
      .select('id, status, repo_id, sha_to, created_at')
      .single()

    if (error || !run) {
      return c.json(errorJson('DB_ERROR', error?.message ?? 'Failed to create run'), 500)
    }
    return c.json({ run }, 201)
  })

  app.post('/drafts/:id/approve', requireAuth, async (c) => {
    const draftId = c.req.param('id')
    if (!draftId) return c.json(errorJson('INVALID_INPUT', 'Missing draft id'), 400)
    const userId = c.get('userId')

    const { data: draft } = await db
      .from('drafts')
      .select('*')
      .eq('id', draftId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!draft) {
      return c.json(errorJson('NOT_FOUND', 'Draft not found'), 404)
    }
    if (draft.status !== 'draft' && draft.status !== 'failed') {
      return c.json(
        errorJson('INVALID_STATE', `Draft cannot be approved from status '${draft.status}'`),
        400,
      )
    }

    const scan = scanSecrets(draft.final_content as string)
    if (scan.hasSecrets) {
      return c.json(
        errorJson(
          'SECRET_DETECTED',
          `Publishing blocked: draft contains potential secret(s): ${scan.types.join(', ')}`,
        ),
        422,
      )
    }

    if (env.PUBLISH_DRY_RUN !== '1') {
      const { data: integration } = await db
        .from('integrations')
        .select('status')
        .eq('user_id', userId)
        .eq('platform', draft.platform)
        .maybeSingle()

      if (!integration || integration.status !== 'active') {
        return c.json(
          errorJson(
            'INTEGRATION_INACTIVE',
            `Connect your ${draft.platform} account before approving`,
          ),
          422,
        )
      }
    }

    const { data: updated, error } = await db
      .from('drafts')
      .update({ status: 'approved', error: null })
      .eq('id', draftId)
      .select('*')
      .single()

    if (error || !updated) {
      return c.json(errorJson('DB_ERROR', error?.message ?? 'Failed to approve draft'), 500)
    }

    // Async style learning (best-effort)
    // Async style learning (best-effort)
    void updateStyleProfileFromEdit({
      db,
      llm: getLlm(),
      userId,
      originalContent: draft.original_content as string,
      finalContent: draft.final_content as string,
    }).catch((e) => logger.warn('Style update failed', { error: String(e) }))

    const isDueNow =
      !updated.scheduled_at || Date.parse(updated.scheduled_at as string) <= Date.now()

    if (isDueNow) {
      await publishApprovedDraft(draftId)
      const { data: latest } = await db.from('drafts').select('*').eq('id', draftId).single()
      return c.json({ draft: latest ?? updated })
    }

    return c.json({ draft: updated })
  })

  app.post('/drafts/:id/regenerate', requireAuth, async (c) => {
    const draftId = c.req.param('id')
    if (!draftId) return c.json(errorJson('INVALID_INPUT', 'Missing draft id'), 400)
    const userId = c.get('userId')
    const body = await c.req.json().catch(() => ({}))
    const parsed = RegenerateDraftRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    const { data: oldDraft } = await db
      .from('drafts')
      .select('*')
      .eq('id', draftId)
      .eq('user_id', userId)
      .maybeSingle()

    if (!oldDraft) {
      return c.json(errorJson('NOT_FOUND', 'Draft not found'), 404)
    }

    const { data: run } = await db
      .from('agent_runs')
      .select('commit_messages')
      .eq('id', oldDraft.run_id)
      .maybeSingle()

    const generated = await regenerateDraftWithLlm({
      llm: getLlm(),
      platform: oldDraft.platform as Platform,
      previousContent: oldDraft.final_content as string,
      previousTitle: (oldDraft.title as string | null) ?? null,
      commitMessages: run?.commit_messages ?? [],
      note: parsed.data.note,
    })

    const { data: newDraft, error: insErr } = await db
      .from('drafts')
      .insert({
        run_id: oldDraft.run_id,
        user_id: userId,
        repo_id: oldDraft.repo_id,
        platform: oldDraft.platform,
        title: generated.title,
        original_content: generated.content,
        final_content: generated.content,
        is_suggestion: oldDraft.is_suggestion,
        status: 'draft',
        parent_draft_id: oldDraft.id,
      })
      .select('*')
      .single()

    if (insErr || !newDraft) {
      return c.json(errorJson('DB_ERROR', insErr?.message ?? 'Failed to save draft'), 500)
    }

    await db.from('drafts').update({ status: 'rejected' }).eq('id', oldDraft.id)
    return c.json({ draft: newDraft }, 201)
  })

  app.post('/drafts/compose', requireAuth, async (c) => {
    const userId = c.get('userId')
    const body = await c.req.json().catch(() => null)
    const parsed = ComposeDraftRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    let repoId = parsed.data.repo_id
    if (!repoId) {
      const { data: firstRepo } = await db
        .from('repos')
        .select('id')
        .eq('user_id', userId)
        .limit(1)
        .maybeSingle()
      repoId = firstRepo?.id as string | undefined
    }
    if (!repoId) {
      return c.json(
        errorJson('NO_REPO_LINKED', 'Link at least one repository before composing a draft'),
        400,
      )
    }

    let title: string | null = parsed.data.title ?? null
    let content = parsed.data.text
    if (parsed.data.polish) {
      const polished = await polishDraftWithLlm({
        llm: getLlm(),
        platform: parsed.data.platform,
        text: parsed.data.text,
        title: parsed.data.title,
      })
      title = polished.title
      content = polished.content
    }

    const { data: run, error: runErr } = await db
      .from('agent_runs')
      .insert({
        user_id: userId,
        repo_id: repoId,
        trigger: 'manual',
        sha_to: `compose-${randomUUID().slice(0, 8)}`,
        platforms: [parsed.data.platform],
        status: 'ready',
      })
      .select('id')
      .single()

    if (runErr || !run) {
      return c.json(errorJson('DB_ERROR', runErr?.message ?? 'Failed to create run'), 500)
    }

    const { data: draft, error: draftErr } = await db
      .from('drafts')
      .insert({
        run_id: run.id,
        user_id: userId,
        repo_id: repoId,
        platform: parsed.data.platform,
        title,
        original_content: content,
        final_content: content,
        is_suggestion: false,
        status: 'draft',
      })
      .select('*')
      .single()

    if (draftErr || !draft) {
      return c.json(errorJson('DB_ERROR', draftErr?.message ?? 'Failed to create draft'), 500)
    }

    return c.json({ draft }, 201)
  })

  app.post('/media/upload-url', requireAuth, async (c) => {
    const userId = c.get('userId')
    const body = await c.req.json().catch(() => null)
    const parsed = MediaUploadUrlRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    const ext = MIME_TO_EXT[parsed.data.mime_type]
    if (!ext) {
      return c.json(errorJson('INVALID_INPUT', 'Unsupported mime_type'), 400)
    }
    const type =
      parsed.data.bytes <= MAX_IMAGE_BYTES && parsed.data.mime_type.startsWith('image/')
        ? 'image'
        : 'video'

    const mediaId = randomUUID()
    const storagePath = `${userId}/${mediaId}.${ext}`

    const { data: signed, error: signErr } = await db.storage
      .from('media')
      .createSignedUploadUrl(storagePath)

    if (signErr || !signed) {
      return c.json(
        errorJson('STORAGE_ERROR', signErr?.message ?? 'Failed to create upload URL'),
        500,
      )
    }

    const { error: insErr } = await db.from('media').insert({
      id: mediaId,
      user_id: userId,
      run_id: parsed.data.run_id ?? null,
      draft_id: parsed.data.draft_id ?? null,
      type,
      source: parsed.data.source,
      storage_path: storagePath,
      mime_type: parsed.data.mime_type,
      bytes: parsed.data.bytes,
    })

    if (insErr) {
      return c.json(errorJson('DB_ERROR', insErr.message), 500)
    }

    return c.json(
      {
        media_id: mediaId,
        storage_path: storagePath,
        upload_url: signed.signedUrl,
        token: signed.token,
      },
      201,
    )
  })

  app.get('/integrations/:platform/start', requireAuth, async (c) => {
    const platform = c.req.param('platform')
    const userId = c.get('userId')
    if (platform === 'bluesky') {
      const handle = c.req.query('handle')?.trim()
      if (!handle) {
        return c.json(errorJson('INVALID_INPUT', 'A Bluesky handle is required'), 400)
      }
      const url = await getBlueskyOAuthClient().authorize(handle, {
        state: userId,
        scope: 'atproto transition:generic',
      })
      return c.json({ url: url.toString() })
    }

    if (platform !== 'linkedin' && platform !== 'x') {
      return c.json(
        errorJson('INVALID_PLATFORM', 'OAuth is only supported for linkedin, x, and bluesky'),
        400,
      )
    }

    const redirectUri = `${env.SERVER_PUBLIC_URL.replace(/\/$/, '')}/integrations/${platform}/callback`
    const exp = Date.now() + 10 * 60_000

    if (platform === 'linkedin') {
      if (!env.LINKEDIN_CLIENT_ID) {
        return c.json(errorJson('NOT_CONFIGURED', 'LINKEDIN_CLIENT_ID is not set'), 500)
      }
      const state = signHmacState({ userId, platform, exp }, env.CREDENTIALS_ENCRYPTION_KEY)
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: env.LINKEDIN_CLIENT_ID,
        redirect_uri: redirectUri,
        state,
        scope: 'openid profile w_member_social',
      })
      return c.json({ url: `https://www.linkedin.com/oauth/v2/authorization?${params}` })
    }

    if (!env.X_CLIENT_ID) {
      return c.json(errorJson('NOT_CONFIGURED', 'X_CLIENT_ID is not set'), 500)
    }
    const codeVerifier = randomBytes(32).toString('base64url')
    const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url')
    const state = signHmacState(
      { userId, platform, exp, codeVerifier },
      env.CREDENTIALS_ENCRYPTION_KEY,
    )
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: env.X_CLIENT_ID,
      redirect_uri: redirectUri,
      scope: 'tweet.read tweet.write users.read offline.access',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    })
    return c.json({ url: `https://x.com/i/oauth2/authorize?${params}` })
  })

  app.get('/oauth/bluesky/client-metadata.json', (c) => {
    return c.json(getBlueskyClientMetadata())
  })

  app.get('/integrations/:platform/callback', async (c) => {
    const platform = c.req.param('platform')
    const code = c.req.query('code')
    const stateToken = c.req.query('state')

    if (platform === 'bluesky') {
      const params = new URL(c.req.url).searchParams
      const result = await getBlueskyOAuthClient().callback(params)
      if (
        !result.state ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          result.state,
        )
      ) {
        return c.json(errorJson('INVALID_STATE', 'Bluesky OAuth state is invalid'), 400)
      }

      await linkBlueskyOAuthSession(result.session.did, result.state)
      const { error } = await db.from('integrations').upsert(
        {
          user_id: result.state,
          platform: 'bluesky',
          account_label: result.session.did,
          credentials_encrypted: encryptSecret(
            JSON.stringify({ did: result.session.did }),
            env.CREDENTIALS_ENCRYPTION_KEY,
          ),
          status: 'active',
        },
        { onConflict: 'user_id,platform' },
      )
      if (error) throw new Error(`Could not save Bluesky integration: ${error.message}`)

      return c.redirect(
        `${env.WEB_PUBLIC_URL.replace(/\/$/, '')}/integrations?connected=bluesky`,
        302,
      )
    }

    if (!code || !stateToken || (platform !== 'linkedin' && platform !== 'x')) {
      return c.json(errorJson('INVALID_CALLBACK', 'Missing code or state'), 400)
    }

    const state = verifyHmacState<{
      userId: string
      platform: string
      exp: number
      codeVerifier?: string
    }>(stateToken, env.CREDENTIALS_ENCRYPTION_KEY)

    if (!state || state.platform !== platform || state.exp < Date.now()) {
      return c.json(errorJson('INVALID_STATE', 'OAuth state is invalid or expired'), 400)
    }

    const redirectUri = `${env.SERVER_PUBLIC_URL.replace(/\/$/, '')}/integrations/${platform}/callback`

    if (platform === 'linkedin') {
      const tokenRes = await fetchImpl('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: env.LINKEDIN_CLIENT_ID,
          client_secret: env.LINKEDIN_CLIENT_SECRET,
        }),
      })
      if (!tokenRes.ok) {
        return c.json(errorJson('OAUTH_ERROR', 'LinkedIn token exchange failed'), 400)
      }
      const tokens = (await tokenRes.json()) as {
        access_token: string
        expires_in: number
        refresh_token?: string
      }

      const meRes = await fetchImpl('https://api.linkedin.com/v2/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      })
      const me = (await meRes.json()) as { sub: string; name?: string }
      const creds = {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: Date.now() + tokens.expires_in * 1000,
        person_urn: `urn:li:person:${me.sub}`,
      }

      await db.from('integrations').upsert(
        {
          user_id: state.userId,
          platform: 'linkedin',
          account_label: me.name ?? me.sub,
          credentials_encrypted: encryptSecret(
            JSON.stringify(creds),
            env.CREDENTIALS_ENCRYPTION_KEY,
          ),
          status: 'active',
        },
        { onConflict: 'user_id,platform' },
      )
    } else {
      const headers: Record<string, string> = {
        'Content-Type': 'application/x-www-form-urlencoded',
      }
      if (env.X_CLIENT_SECRET) {
        const basic = Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString('base64')
        headers.Authorization = `Basic ${basic}`
      }
      const tokenRes = await fetchImpl('https://api.x.com/2/oauth2/token', {
        method: 'POST',
        headers,
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: env.X_CLIENT_ID,
          code_verifier: state.codeVerifier ?? '',
        }),
      })
      if (!tokenRes.ok) {
        return c.json(errorJson('OAUTH_ERROR', 'X token exchange failed'), 400)
      }
      const tokens = (await tokenRes.json()) as {
        access_token: string
        expires_in: number
        refresh_token?: string
      }

      const meRes = await fetchImpl('https://api.x.com/2/users/me', {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      })
      const me = (await meRes.json()) as { data?: { username?: string } }
      const creds = {
        access_token: tokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: Date.now() + tokens.expires_in * 1000,
        username: me.data?.username,
      }

      await db.from('integrations').upsert(
        {
          user_id: state.userId,
          platform: 'x',
          account_label: me.data?.username ? `@${me.data.username}` : 'X account',
          credentials_encrypted: encryptSecret(
            JSON.stringify(creds),
            env.CREDENTIALS_ENCRYPTION_KEY,
          ),
          status: 'active',
        },
        { onConflict: 'user_id,platform' },
      )
    }

    return c.redirect(
      `${env.WEB_PUBLIC_URL.replace(/\/$/, '')}/integrations?connected=${platform}`,
      302,
    )
  })

  app.delete('/integrations/bluesky', requireAuth, async (c) => {
    const userId = c.get('userId')
    const { data: integration, error: readError } = await db
      .from('integrations')
      .select('id, credentials_encrypted')
      .eq('user_id', userId)
      .eq('platform', 'bluesky')
      .maybeSingle()

    if (readError) return c.json(errorJson('DB_ERROR', readError.message), 500)
    if (!integration) return c.json(errorJson('NOT_FOUND', 'Bluesky is not connected'), 404)

    const credentials = JSON.parse(
      decryptSecret(integration.credentials_encrypted as string, env.CREDENTIALS_ENCRYPTION_KEY),
    ) as { did?: string }
    if (!credentials.did) {
      return c.json(errorJson('INVALID_INTEGRATION', 'Bluesky account DID is missing'), 500)
    }

    await getBlueskyOAuthClient().revoke(credentials.did)
    const { error } = await db
      .from('integrations')
      .delete()
      .eq('id', integration.id as string)
      .eq('user_id', userId)
    if (error) return c.json(errorJson('DB_ERROR', error.message), 500)
    return c.json({ ok: true })
  })

  app.put('/integrations/:platform/key', requireAuth, async (c) => {
    const platform = c.req.param('platform')
    const userId = c.get('userId')
    if (platform !== 'devto' && platform !== 'hashnode') {
      return c.json(
        errorJson('INVALID_PLATFORM', 'API key auth is only supported for devto and hashnode'),
        400,
      )
    }

    const body = await c.req.json().catch(() => null)
    const parsed = PutIntegrationKeyRequestSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(errorJson('INVALID_INPUT', parsed.error.message), 400)
    }

    let accountLabel = platform
    let credsPayload: Record<string, unknown> = { api_key: parsed.data.api_key }

    if (platform === 'devto') {
      const res = await fetchImpl('https://dev.to/api/users/me', {
        headers: {
          'api-key': parsed.data.api_key,
          Accept: 'application/vnd.forem.api-v1+json',
        },
      })
      if (!res.ok) {
        return c.json(errorJson('INVALID_KEY', 'Dev.to API key validation failed'), 422)
      }
      const user = (await res.json()) as { username?: string }
      accountLabel = user.username ? `@${user.username}` : 'Dev.to'
      credsPayload = { api_key: parsed.data.api_key, username: user.username }
    } else {
      let res: Response
      try {
        res = await fetchImpl('https://gql.hashnode.com', {
          method: 'POST',
          headers: {
            Authorization: parsed.data.api_key,
            'Content-Type': 'application/json',
          },
          redirect: 'manual',
          body: JSON.stringify({
            query: 'query { me { username publications(first: 1) { edges { node { id } } } } }',
          }),
        })
      } catch (error) {
        logger.error('integration_validation_upstream_error', {
          requestId: c.get('requestId'),
          platform,
          upstream: 'gql.hashnode.com',
          error: error instanceof Error ? error.message : String(error),
        })
        return c.json(errorJson('UPSTREAM_ERROR', 'Could not reach the Hashnode API'), 502)
      }

      const contentType = res.headers.get('content-type') ?? 'unknown'
      if (res.status >= 300 && res.status < 400) {
        const redirectLocation = res.headers.get('location')
        logger.warn('integration_validation_upstream_redirect', {
          requestId: c.get('requestId'),
          platform,
          upstream: 'gql.hashnode.com',
          upstreamStatus: res.status,
          redirectLocation,
        })
        return c.json(
          errorJson(
            'UPSTREAM_REDIRECT',
            `Hashnode redirected its GraphQL API request${redirectLocation ? ` to ${redirectLocation}` : ''}. Check Hashnode publication API access.`,
          ),
          502,
        )
      }

      if (!res.ok) {
        const status = res.status >= 500 || res.status === 429 ? 502 : 422
        logger.warn('integration_validation_upstream_rejected', {
          requestId: c.get('requestId'),
          platform,
          upstream: 'gql.hashnode.com',
          upstreamStatus: res.status,
          contentType,
        })
        return c.json(
          errorJson(
            status === 422 ? 'INVALID_KEY' : 'UPSTREAM_ERROR',
            status === 422
              ? `Hashnode rejected the API key (HTTP ${res.status})`
              : `Hashnode API returned HTTP ${res.status}`,
          ),
          status,
        )
      }

      let gql: {
        data?: {
          me?: {
            username?: string
            publications?: { edges?: Array<{ node?: { id?: string } }> }
          }
        }
      }
      try {
        gql = (await res.json()) as typeof gql
      } catch {
        logger.error('integration_validation_invalid_response', {
          requestId: c.get('requestId'),
          platform,
          upstream: 'gql.hashnode.com',
          upstreamStatus: res.status,
          contentType,
        })
        return c.json(
          errorJson(
            'UPSTREAM_ERROR',
            `Hashnode returned a non-JSON response (HTTP ${res.status}, ${contentType})`,
          ),
          502,
        )
      }

      const pubId = gql.data?.me?.publications?.edges?.[0]?.node?.id
      if (!gql.data?.me || !pubId) {
        return c.json(errorJson('INVALID_KEY', 'Hashnode key valid but no publication found'), 422)
      }
      accountLabel = gql.data.me.username ? `@${gql.data.me.username}` : 'Hashnode'
      credsPayload = { api_key: parsed.data.api_key, publication_id: pubId }
    }

    const { data: integration, error } = await db
      .from('integrations')
      .upsert(
        {
          user_id: userId,
          platform,
          account_label: accountLabel,
          credentials_encrypted: encryptSecret(
            JSON.stringify(credsPayload),
            env.CREDENTIALS_ENCRYPTION_KEY,
          ),
          status: 'active',
        },
        { onConflict: 'user_id,platform' },
      )
      .select('id, platform, account_label, status, created_at, updated_at')
      .single()

    if (error || !integration) {
      return c.json(errorJson('DB_ERROR', error?.message ?? 'Failed to store integration'), 500)
    }

    return c.json({ integration })
  })

  app.post('/webhooks/github', async (c) => {
    const contentLength = Number(c.req.header('content-length') ?? '0')
    if (contentLength > 5 * 1024 * 1024) {
      return c.json(errorJson('PAYLOAD_TOO_LARGE', 'Webhook payload exceeds 5 MB'), 413)
    }

    const rawBytes = new Uint8Array(await c.req.arrayBuffer())
    if (rawBytes.byteLength > 5 * 1024 * 1024) {
      return c.json(errorJson('PAYLOAD_TOO_LARGE', 'Webhook payload exceeds 5 MB'), 413)
    }

    const sig = c.req.header('x-hub-signature-256')
    if (!verifyGitHubSignature(rawBytes, sig, env.GITHUB_WEBHOOK_SECRET)) {
      return c.json(errorJson('INVALID_SIGNATURE', 'Invalid webhook signature'), 401)
    }

    const event = c.req.header('x-github-event')
    const payload = JSON.parse(Buffer.from(rawBytes).toString('utf8')) as Record<string, unknown>

    if (event === 'installation' && payload.action === 'deleted') {
      const inst = payload.installation as { id?: number } | undefined
      if (inst?.id) {
        await db.from('repos').update({ installation_id: null }).eq('installation_id', inst.id)
      }
      return c.json({ ok: true })
    }

    if (event !== 'push') {
      return c.json({ ok: true, ignored: true })
    }

    const ref = String(payload.ref ?? '')
    if (!ref.startsWith('refs/heads/')) {
      return c.json({ ok: true, ignored: 'not_a_branch' })
    }

    const after = String(payload.after ?? '')
    const before = String(payload.before ?? '')
    if (!after || /^0+$/.test(after) || payload.deleted === true) {
      return c.json({ ok: true, ignored: 'branch_deleted' })
    }

    const repoPayload = payload.repository as { id?: number } | undefined
    if (!repoPayload?.id) {
      return c.json({ ok: true, ignored: 'missing_repo' })
    }

    const { data: repo } = await db
      .from('repos')
      .select('id, user_id, mode, paused')
      .eq('github_repo_id', repoPayload.id)
      .maybeSingle()

    if (!repo || repo.paused) {
      return c.json({ ok: true, ignored: repo ? 'paused' : 'unlinked' })
    }

    const commits = Array.isArray(payload.commits)
      ? (payload.commits as Array<{ message?: string }>)
      : []
    const messages = commits.map((cm) => String(cm.message ?? ''))
    const parsed = parseCommitTags(messages)

    let trigger: 'tag' | 'auto' | null = null
    if (parsed.triggered) {
      trigger = 'tag'
    } else if (repo.mode === 'auto') {
      trigger = 'auto'
    }

    if (!trigger) {
      return c.json({ ok: true, ignored: 'untagged' })
    }

    const { data: profile } = await db
      .from('profiles')
      .select('default_platforms')
      .eq('id', repo.user_id)
      .maybeSingle()

    const platforms = resolvePlatforms(
      parsed.platforms,
      (profile?.default_platforms as Platform[]) ?? ['linkedin'],
    )

    const { error: insErr } = await db.from('agent_runs').insert({
      user_id: repo.user_id,
      repo_id: repo.id,
      trigger,
      sha_from: /^0+$/.test(before) ? null : before,
      sha_to: after,
      branch: ref.slice('refs/heads/'.length),
      commit_messages: messages,
      platforms,
      status: 'queued',
    })

    // 23505 = unique_violation on agent_runs_dedupe -> idempotent 200
    if (insErr && insErr.code !== '23505') {
      return c.json(errorJson('DB_ERROR', insErr.message), 500)
    }

    return c.json({ ok: true, trigger })
  })


  app.get('/get-config', (c) => {
    const SERVER_PUBLIC_URL = "https://server-silent-sun-1695.fly.dev";
    const config = {
      serverUrl: SERVER_PUBLIC_URL,
      supabaseUrl: env.SUPABASE_URL,
      supabaseAnonKey: env.SUPABASE_ANON_KEY,
    } as const
    return c.json({ config })
  })

  app.get('/cli/latest', async (c) => {
    const base = env.CLI_DOWNLOAD_URL?.replace(/\/$/, '')

    const response = await fetch(
      'https://api.github.com/repos/WaleX-projects/commitdev-/releases/latest',
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'CommitDev-API',
        },
      },
    )

    if (!response.ok) {
      return c.json(
        { error: 'Failed to fetch latest CLI release' },
        502,
      )
    }

    const release = await response.json() as {
      tag_name: string
    }

    const version = release.tag_name

    return c.json({
      version,
      downloads: base
        ? {
          'linux-x64': `${base}/cdv-linux-x64`,
          'darwin-arm64': `${base}/cdv-darwin-arm64`,
          'darwin-x64': `${base}/cdv-darwin-x64`,
          'windows-x64': `${base}/cdv-windows-x64.exe`,
        }
        : {},
      checksums_url: base ? `${base}/SHA256SUMS` : undefined,
    })
  })

  return app
}
