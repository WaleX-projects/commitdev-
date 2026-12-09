import * as p from '@clack/prompts'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import {
  clearConfigDirectory,
  EXIT_USER_ERROR,
  getConfigDir,
  loadConfig,
  loadSession,
  saveConfig,
} from '../config.ts'
import {
  getGitRoot,
  getOriginRemote,
  installPrePushHook,
  parseGitHubRemote,
  resolveHooksDir,
  uninstallPrePushHook,
} from '../git.ts'
import { theme } from '../theme.ts'
import { ensureTty, openBrowser } from '../utils.ts'
import { cmdLogin } from './auth.ts'

export async function cmdInit(): Promise<void> {
  ensureTty('`cdv init` requires an interactive terminal.')

  const root = getGitRoot()
  if (!root) {
    throw new CliError('Not inside a Git repository.', EXIT_USER_ERROR)
  }

  const remote = getOriginRemote(root)
  if (!remote) {
    throw new CliError('No `origin` remote found. Add a GitHub remote first.', EXIT_USER_ERROR)
  }

  const parsed = parseGitHubRemote(remote)
  if (!parsed) {
    throw new CliError(
      `Remote '${remote}' is not a GitHub repository. CommitDev currently supports GitHub.`,
      EXIT_USER_ERROR,
    )
  }

  p.intro(`${theme.accent('cdv')} init — ${theme.mint(parsed.fullName)}`)

  if (!loadSession()?.refresh_token) {
    await cmdLogin()
  }

  const ctx = await getAuthenticatedContext()
  const spin = p.spinner()
  spin.start(`Checking GitHub App access for ${parsed.fullName}...`)

  let foundRepo: { github_repo_id: number; full_name: string } | undefined
  const checkDeadline = Date.now() + 2 * 60_000

  const fetchRepos = async () => {
    const res = await serverRequest<{
      repos: Array<{ github_repo_id: number; full_name: string }>
    }>('/github/repos', { accessToken: ctx.accessToken })
    return res.repos.find((r) => r.full_name.toLowerCase() === parsed.fullName.toLowerCase())
  }

  foundRepo = await fetchRepos()
  if (!foundRepo) {
    spin.stop(theme.warning('GitHub App is not yet installed on this repository.'))
    const installUrl = 'https://github.com/apps/commit2dev/installations/new'
    console.log(`Install the CommitDev GitHub App here: ${theme.accent(installUrl)}`)
    openBrowser(installUrl)

    const waitSpin = p.spinner()
    waitSpin.start('Waiting up to 2 minutes for GitHub App installation...')
    while (!foundRepo && Date.now() < checkDeadline) {
      await Bun.sleep(3000)
      foundRepo = await fetchRepos()
    }
    if (!foundRepo) {
      waitSpin.stop(theme.error('GitHub App installation not detected yet.'))
      throw new CliError(
        'Install the GitHub App on the repository and re-run `cdv init`.',
        EXIT_USER_ERROR,
      )
    }
    waitSpin.stop(theme.success('GitHub App detected.'))
  } else {
    spin.stop(theme.success('GitHub App access verified.'))
  }

  const linkRes = await serverRequest<{
    repo: { id: string; full_name: string; mode: string }
  }>('/repos/link', {
    method: 'POST',
    accessToken: ctx.accessToken,
    body: { github_repo_id: foundRepo.github_repo_id },
  })

  const hooksDir = resolveHooksDir(root)
  const hookPath = installPrePushHook(hooksDir)
  saveConfig({ defaultRepoId: linkRes.repo.id })
  p.log.success(`Installed pre-push hook at ${theme.muted(hookPath)}`)

  const mode = await p.select({
    message: 'Choose trigger mode for this repository:',
    options: [
      { value: 'tag', label: 'tag (default)', hint: 'Only commits with [post] or [commitdev]' },
      { value: 'auto', label: 'auto', hint: 'Tagged commits + AI evaluates untagged pushes' },
    ],
    initialValue: 'tag',
  })
  if (p.isCancel(mode)) {
    p.cancel('Cancelled.')
    process.exit(0)
  }

  await ctx.supabase.from('repos').update({ mode }).eq('id', linkRes.repo.id)

  const connectNow = await p.confirm({
    message: 'Open the web integrations page to connect LinkedIn / X / Dev.to / Hashnode?',
    initialValue: true,
  })
  if (!p.isCancel(connectNow) && connectNow) {
    const cfg = loadConfig()
    const integrationsUrl = `${cfg.serverUrl.replace(':8787', ':5173')}/integrations`
    openBrowser(integrationsUrl)
  }

  p.outro(
    `${theme.success('Ready!')} Push a commit with ${theme.accent('[post]')} or run ${theme.accent('cdv')}.`,
  )
}

export async function cmdUninstall(purge: boolean): Promise<void> {
  const root = getGitRoot()
  if (root) {
    const hooksDir = resolveHooksDir(root)
    const removed = uninstallPrePushHook(hooksDir)
    if (removed) {
      console.log(`${theme.success('Removed')} CommitDev hook block from ${hooksDir}/pre-push`)
    } else {
      console.log(theme.muted('No CommitDev hook block found.'))
    }
  }

  if (purge) {
    ensureTty('`cdv uninstall --purge` requires confirmation in an interactive terminal.')
    const confirmed = await p.confirm({
      message: 'Delete this repository and all its runs/drafts from CommitDev?',
      initialValue: false,
    })
    if (p.isCancel(confirmed) || !confirmed) {
      console.log('Cancelled purge.')
      return
    }
    const ctx = await getAuthenticatedContext()
    const remote = root ? getOriginRemote(root) : null
    const fullName = remote ? parseGitHubRemote(remote)?.fullName : null
    if (fullName) {
      await ctx.supabase.from('repos').delete().eq('user_id', ctx.userId).eq('full_name', fullName)
      console.log(`${theme.success('Purged')} ${fullName} from CommitDev.`)
    }
  }

  const configDir = getConfigDir()
  if (clearConfigDirectory()) {
    console.log(`${theme.success('Removed')} local CLI configuration and session from ${configDir}`)
  } else {
    console.log(theme.muted(`No local CLI configuration found at ${configDir}.`))
  }
}
