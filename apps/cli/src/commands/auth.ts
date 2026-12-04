import * as p from '@clack/prompts'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import { clearSession, EXIT_USER_ERROR, saveSession } from '../config.ts'
import { theme } from '../theme.ts'
import { ensureTty, getCurrentRepoFullName, openBrowser } from '../utils.ts'

export async function cmdLogin(): Promise<void> {
  ensureTty('Login requires an interactive terminal.')

  const spin = p.spinner()
  spin.start('Starting device login...')
  const start = await serverRequest<{
    device_code: string
    user_code: string
    verification_url: string
    interval: number
    expires_in: number
  }>('/auth/device/start', { method: 'POST' })
  spin.stop(
    `Open ${theme.accent(start.verification_url)} and enter code ${theme.primary(start.user_code)}`,
  )

  openBrowser(`${start.verification_url}?code=${encodeURIComponent(start.user_code)}`)

  const waitSpin = p.spinner()
  waitSpin.start('Waiting for browser approval...')
  const deadline = Date.now() + start.expires_in * 1000

  while (Date.now() < deadline) {
    await Bun.sleep(start.interval * 1000)
    const poll = await serverRequest<
      { status: 'pending' } | { status: 'expired' } | { status: 'approved'; refresh_token: string }
    >('/auth/device/poll', {
      method: 'POST',
      body: { device_code: start.device_code },
    })

    if (poll.status === 'expired') {
      waitSpin.stop(theme.error('Login code expired.'))
      throw new CliError('Device code expired. Run `cdv login` again.', EXIT_USER_ERROR)
    }

    if (poll.status === 'approved') {
      saveSession({ refresh_token: poll.refresh_token })
      const ctx = await getAuthenticatedContext()
      const { data: profile } = await ctx.supabase
        .from('profiles')
        .select('github_login')
        .eq('id', ctx.userId)
        .maybeSingle()

      waitSpin.stop(
        `${theme.success('Logged in')} as ${theme.accent(String(profile?.github_login ?? ctx.userId))}`,
      )
      return
    }
  }

  waitSpin.stop(theme.error('Timed out waiting for login.'))
  throw new CliError('Timed out waiting for browser approval.', EXIT_USER_ERROR)
}

export async function cmdLogout(): Promise<void> {
  clearSession()
  console.log(`${theme.success('Logged out.')}`)
}

export async function cmdWhoami(jsonFlag: boolean): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const { data: profile } = await ctx.supabase
    .from('profiles')
    .select('github_login, display_name, default_platforms, auto_publish')
    .eq('id', ctx.userId)
    .maybeSingle()

  const { data: integrations } = await ctx.supabase
    .from('integrations')
    .select('platform, account_label, status')
    .eq('user_id', ctx.userId)

  const fullName = getCurrentRepoFullName()
  let repo: Record<string, unknown> | null = null
  if (fullName) {
    const { data } = await ctx.supabase
      .from('repos')
      .select('id, full_name, mode, paused')
      .eq('user_id', ctx.userId)
      .eq('full_name', fullName)
      .maybeSingle()
    repo = data
  }

  if (jsonFlag) {
    console.log(
      JSON.stringify({
        user_id: ctx.userId,
        profile,
        repo,
        integrations: integrations ?? [],
      }),
    )
    return
  }

  console.log(`Account:   ${theme.accent(String(profile?.github_login ?? ctx.userId))}`)
  console.log(
    `Repo:      ${repo ? `${theme.mint(String(repo.full_name))} (mode=${repo.mode}, paused=${repo.paused})` : theme.muted('not linked in current directory')}`,
  )
  const activePlatforms = (integrations ?? [])
    .filter((i) => i.status === 'active')
    .map((i) => `${i.platform}${i.account_label ? ` (${i.account_label})` : ''}`)
  console.log(
    `Platforms: ${activePlatforms.length ? theme.primary(activePlatforms.join(', ')) : theme.muted('none connected')}`,
  )
}
