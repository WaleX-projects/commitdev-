import { createHash } from 'node:crypto'
import { accessSync, constants, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as p from '@clack/prompts'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import { CLI_VERSION, EXIT_USER_ERROR, loadConfig, loadSession } from '../config.ts'
import { getGitRoot, installPrePushHook, isPrePushHookInstalled, resolveHooksDir } from '../git.ts'
import { theme } from '../theme.ts'
import { getCurrentRepoFullName } from '../utils.ts'
import { cmdLogin } from './auth.ts'

export async function cmdStatus(jsonFlag: boolean): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const root = getGitRoot()
  const hookInstalled = root ? isPrePushHookInstalled(resolveHooksDir(root)) : false

  const [runsRes, questionsRes, draftsRes, postRes, intsRes] = await Promise.all([
    ctx.supabase
      .from('agent_runs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', ctx.userId)
      .in('status', ['queued', 'investigating', 'waiting_for_user', 'drafting']),
    ctx.supabase
      .from('agent_questions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', ctx.userId)
      .eq('status', 'pending'),
    ctx.supabase
      .from('drafts')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', ctx.userId)
      .eq('status', 'draft'),
    ctx.supabase
      .from('posts')
      .select('platform, url, published_at')
      .eq('user_id', ctx.userId)
      .order('published_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    ctx.supabase
      .from('integrations')
      .select('platform, status')
      .eq('user_id', ctx.userId)
      .eq('status', 'active'),
  ])

  const summary = {
    runs_in_flight: runsRes.count ?? 0,
    pending_questions: questionsRes.count ?? 0,
    pending_drafts: draftsRes.count ?? 0,
    last_post: postRes.data ?? null,
    hook_installed: hookInstalled,
    session_valid: true,
    connected_platforms: (intsRes.data ?? []).map((i) => i.platform),
  }

  if (jsonFlag) {
    console.log(JSON.stringify(summary))
    return
  }

  console.log(`Session:    ${theme.success('valid')}`)
  console.log(
    `Hook:       ${hookInstalled ? theme.success('installed') : theme.warning('not installed')}`,
  )
  console.log(`In flight:  ${summary.runs_in_flight}`)
  console.log(`Questions:  ${summary.pending_questions}`)
  console.log(`Drafts:     ${summary.pending_drafts}`)
  console.log(
    `Platforms:  ${summary.connected_platforms.length ? theme.accent(summary.connected_platforms.join(', ')) : theme.muted('none')}`,
  )
  console.log(
    `Last post:  ${summary.last_post ? `${summary.last_post.platform} ${summary.last_post.url ?? ''}` : theme.muted('none')}`,
  )
}

export async function cmdDoctor(fix: boolean, jsonFlag: boolean): Promise<void> {
  const checks: Array<{ name: string; ok: boolean; detail: string; fix?: string }> = []
  const cfg = loadConfig()

  const gitBin = Bun.which('git')
  checks.push({
    name: 'git',
    ok: Boolean(gitBin),
    detail: gitBin ? `Found at ${gitBin}` : 'git binary not found on PATH',
    fix: 'Install Git and ensure it is on PATH',
  })

  const root = getGitRoot()
  const fullName = getCurrentRepoFullName()
  let hooksDir: string | null = null
  let hookOk = false
  if (root) {
    hooksDir = resolveHooksDir(root)
    hookOk = isPrePushHookInstalled(hooksDir)
    if (hookOk) {
      try {
        accessSync(join(hooksDir, 'pre-push'), constants.X_OK)
      } catch {
        hookOk = false
      }
    }
    if (!hookOk && fix && hooksDir) {
      installPrePushHook(hooksDir)
      hookOk = true
    }
  }
  checks.push({
    name: 'hook',
    ok: hookOk,
    detail: hookOk
      ? 'pre-push hook installed and executable'
      : 'CommitDev pre-push hook missing or not executable',
    fix: 'Run `cdv doctor --fix` or `cdv init`',
  })

  let serverOk = false
  let clockOk = true
  try {
    const res = await fetch(`${cfg.serverUrl.replace(/\/$/, '')}/healthz`, {
      signal: AbortSignal.timeout(10_000),
    })
    serverOk = res.ok
    const dateHdr = res.headers.get('date')
    if (dateHdr) {
      const skew = Math.abs(Date.now() - Date.parse(dateHdr))
      clockOk = skew < 5 * 60_000
    }
  } catch {
    serverOk = false
  }
  checks.push({
    name: 'server',
    ok: serverOk,
    detail: serverOk ? `Reachable at ${cfg.serverUrl}` : `Cannot reach ${cfg.serverUrl}`,
    fix: 'Verify CDV_SERVER_URL and server status',
  })
  checks.push({
    name: 'clock_skew',
    ok: clockOk,
    detail: clockOk ? 'System clock within 5 minutes of server' : 'System clock skew >= 5 minutes',
    fix: 'Sync system clock via NTP',
  })

  let sessionOk = Boolean(loadSession()?.refresh_token)
  let accessToken = ''
  let userId = ''
  let repoLinked = false
  let appInstalled = false
  let hasIntegration = false

  try {
    const ctx = await getAuthenticatedContext()
    sessionOk = true
    accessToken = ctx.accessToken
    userId = ctx.userId

    if (fullName) {
      const { data: repo } = await ctx.supabase
        .from('repos')
        .select('id')
        .eq('user_id', userId)
        .eq('full_name', fullName)
        .maybeSingle()
      repoLinked = Boolean(repo)
    }

    const { data: ints } = await ctx.supabase
      .from('integrations')
      .select('id')
      .eq('user_id', userId)
      .eq('status', 'active')
    hasIntegration = (ints?.length ?? 0) > 0

    if (serverOk && fullName) {
      const gh = await serverRequest<{ repos: Array<{ full_name: string }> }>('/github/repos', {
        accessToken,
      })
      appInstalled = gh.repos.some((r) => r.full_name.toLowerCase() === fullName.toLowerCase())
    }
  } catch {
    sessionOk = false
    if (fix && process.stdin.isTTY) {
      await cmdLogin()
      sessionOk = true
    }
  }

  checks.push({
    name: 'session',
    ok: sessionOk,
    detail: sessionOk ? 'Authenticated session valid' : 'Not logged in or session expired',
    fix: 'Run `cdv login`',
  })
  checks.push({
    name: 'repo_linked',
    ok: repoLinked,
    detail: repoLinked
      ? `Linked ${fullName}`
      : `Current repo (${fullName ?? 'none'}) is not linked`,
    fix: 'Run `cdv init`',
  })
  checks.push({
    name: 'github_app',
    ok: appInstalled,
    detail: appInstalled ? 'GitHub App has access to repo' : 'GitHub App not detected on repo',
    fix: 'Install the CommitDev GitHub App on this repository',
  })
  checks.push({
    name: 'integrations',
    ok: hasIntegration,
    detail: hasIntegration
      ? 'At least one publishing integration active'
      : 'No active publishing integrations',
    fix: 'Run `cdv connect <platform>`',
  })

  if (jsonFlag) {
    console.log(JSON.stringify({ checks }))
    return
  }

  for (const c of checks) {
    const badge = c.ok ? theme.success('PASS') : theme.error('FAIL')
    console.log(
      `${badge} ${c.name.padEnd(14)} ${c.detail}${!c.ok && c.fix ? theme.muted(` — Fix: ${c.fix}`) : ''}`,
    )
  }
}

export async function cmdSync(): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const fullName = getCurrentRepoFullName()
  if (!fullName) {
    throw new CliError('Not inside a GitHub repository.', EXIT_USER_ERROR)
  }
  const res = await serverRequest<{
    repo: { full_name: string; default_branch: string; is_private: boolean }
  }>('/repos/link', {
    method: 'POST',
    accessToken: ctx.accessToken,
    body: { full_name: fullName },
  })
  console.log(
    `${theme.success('Synced')} ${res.repo.full_name} (default_branch=${res.repo.default_branch}, private=${res.repo.is_private})`,
  )
}

function getPlatformTargetKey(): string {
  const os = process.platform === 'win32' ? 'windows' : process.platform
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  return `${os}-${arch}`
}

export async function cmdUpdate(): Promise<void> {
  const latest = await serverRequest<{
    version: string
    downloads: Record<string, string>
    checksums_url?: string
  }>('/cli/latest')

  if (latest.version === CLI_VERSION) {
    console.log(`${theme.success('Up to date')} (v${CLI_VERSION}).`)
    return
  }

  const target = getPlatformTargetKey()
  const url = latest.downloads[target]
  if (!url) {
    throw new CliError(`No release binary available for ${target}.`, EXIT_USER_ERROR)
  }

  const spin = p.spinner()
  spin.start(`Downloading cdv v${latest.version} for ${target}...`)
  const binRes = await fetch(url, { signal: AbortSignal.timeout(60_000) })
  if (!binRes.ok) {
    spin.stop(theme.error('Download failed.'))
    throw new CliError(`Failed to download binary (${binRes.status})`, EXIT_USER_ERROR)
  }
  const bytes = new Uint8Array(await binRes.arrayBuffer())

  if (latest.checksums_url) {
    const sumRes = await fetch(latest.checksums_url, { signal: AbortSignal.timeout(15_000) })
    if (sumRes.ok) {
      const sumsText = await sumRes.text()
      const fileName = url.split('/').pop() ?? ''
      const expectedLine = sumsText.split('\n').find((l) => l.includes(fileName))
      if (expectedLine) {
        const expectedHash = expectedLine.trim().split(/\s+/)[0]?.toLowerCase()
        const actualHash = createHash('sha256').update(bytes).digest('hex').toLowerCase()
        if (expectedHash && expectedHash !== actualHash) {
          spin.stop(theme.error('Checksum mismatch!'))
          throw new CliError('Downloaded binary failed SHA-256 verification.', EXIT_USER_ERROR)
        }
      }
    }
  }

  const execPath = process.execPath
  if (process.platform === 'win32') {
    const nextPath = `${execPath}.new`
    writeFileSync(nextPath, bytes)
    spin.stop(
      `${theme.success('Downloaded')} v${latest.version} to ${nextPath}. Replace ${execPath} on next launch.`,
    )
    return
  }

  const tmpPath = `${execPath}.tmp`
  writeFileSync(tmpPath, bytes, { mode: 0o755 })
  renameSync(tmpPath, execPath)
  spin.stop(`${theme.success('Updated')} cdv to v${latest.version}.`)
}
