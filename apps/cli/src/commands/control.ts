import * as p from '@clack/prompts'
import { PLATFORMS, type Platform } from '@commitdev/shared'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import { EXIT_USER_ERROR } from '../config.ts'
import { theme } from '../theme.ts'
import { ensureTty, getCurrentRepoFullName, openBrowser } from '../utils.ts'

async function getCurrentLinkedRepo(ctx: Awaited<ReturnType<typeof getAuthenticatedContext>>) {
  const fullName = getCurrentRepoFullName()
  if (!fullName) {
    throw new CliError('Not inside a GitHub repository.', EXIT_USER_ERROR)
  }
  const { data: repo } = await ctx.supabase
    .from('repos')
    .select('*')
    .eq('user_id', ctx.userId)
    .eq('full_name', fullName)
    .maybeSingle()

  if (!repo) {
    throw new CliError(`Repository ${fullName} is not linked. Run \`cdv init\`.`, EXIT_USER_ERROR)
  }
  return repo as { id: string; full_name: string; mode: string; paused: boolean }
}

export async function cmdAuto(value?: string): Promise<void> {
  if (value !== 'on' && value !== 'off') {
    throw new CliError('Usage: cdv auto on|off', EXIT_USER_ERROR)
  }
  const ctx = await getAuthenticatedContext()
  const repo = await getCurrentLinkedRepo(ctx)
  const mode = value === 'on' ? 'auto' : 'tag'
  await ctx.supabase.from('repos').update({ mode }).eq('id', repo.id)
  console.log(`${theme.success('Updated')} ${repo.full_name} mode to ${theme.accent(mode)}.`)
}

export async function cmdPause(paused: boolean): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const repo = await getCurrentLinkedRepo(ctx)
  await ctx.supabase.from('repos').update({ paused }).eq('id', repo.id)
  console.log(`${paused ? theme.warning('Paused') : theme.success('Resumed')} ${repo.full_name}.`)
}

export async function cmdConnect(platformArg?: string): Promise<void> {
  if (!platformArg || !(PLATFORMS as readonly string[]).includes(platformArg)) {
    throw new CliError(`Specify a platform: ${PLATFORMS.join(', ')}`, EXIT_USER_ERROR)
  }
  const platform = platformArg as Platform
  const ctx = await getAuthenticatedContext()

  if (platform === 'devto' || platform === 'hashnode') {
    ensureTty(`Connecting ${platform} requires an interactive terminal.`)
    const apiKey = await p.password({
      message: `Enter your ${platform} API key:`,
    })
    if (p.isCancel(apiKey) || !apiKey) return

    const spin = p.spinner()
    spin.start(`Validating ${platform} API key...`)
    const res = await serverRequest<{ integration: { account_label: string | null } }>(
      `/integrations/${platform}/key`,
      {
        method: 'PUT',
        accessToken: ctx.accessToken,
        body: { api_key: apiKey },
      },
    )
    spin.stop(
      `${theme.success('Connected')} ${theme.accent(platform)} (${res.integration.account_label ?? 'active'})`,
    )
    return
  }

  let startPath = `/integrations/${platform}/start`
  if (platform === 'bluesky') {
    ensureTty('Connecting Bluesky requires an interactive terminal.')
    const handle = await p.text({
      message: 'Your Bluesky handle:',
      placeholder: 'yourname.bsky.social',
      validate: (value) => (value?.trim() ? undefined : 'Enter a Bluesky handle.'),
    })
    if (p.isCancel(handle)) return
    startPath += `?handle=${encodeURIComponent(handle.trim().replace(/^@/, ''))}`
  }

  const { url } = await serverRequest<{ url: string }>(startPath, {
    accessToken: ctx.accessToken,
  })
  console.log(`Opening ${theme.accent(platform)} authorization in your browser...`)
  openBrowser(url)

  const spin = p.spinner()
  spin.start(`Waiting for ${platform} authorization...`)
  const deadline = Date.now() + 2 * 60_000
  while (Date.now() < deadline) {
    await Bun.sleep(2000)
    const { data } = await ctx.supabase
      .from('integrations')
      .select('status, account_label')
      .eq('user_id', ctx.userId)
      .eq('platform', platform)
      .maybeSingle()
    if (data?.status === 'active') {
      spin.stop(
        `${theme.success('Connected')} ${theme.accent(platform)} (${data.account_label ?? 'active'})`,
      )
      return
    }
  }
  spin.stop(theme.warning('Timed out waiting for OAuth callback.'))
}

export async function cmdDisconnect(platformArg?: string): Promise<void> {
  if (!platformArg || !(PLATFORMS as readonly string[]).includes(platformArg)) {
    throw new CliError(`Specify a platform: ${PLATFORMS.join(', ')}`, EXIT_USER_ERROR)
  }
  const ctx = await getAuthenticatedContext()
  if (platformArg === 'bluesky') {
    await serverRequest('/integrations/bluesky', {
      method: 'DELETE',
      accessToken: ctx.accessToken,
    })
  } else {
    await ctx.supabase
      .from('integrations')
      .delete()
      .eq('user_id', ctx.userId)
      .eq('platform', platformArg)
  }
  console.log(`${theme.success('Disconnected')} ${theme.accent(platformArg)}.`)
}

export async function cmdConfig(action?: string, key?: string, value?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()

  if (!action) {
    ensureTty('Pass `get` or `set` when running non-interactively.')
    const { data: profile } = await ctx.supabase
      .from('profiles')
      .select('default_platforms, auto_publish')
      .eq('id', ctx.userId)
      .single()

    const autoPub = await p.confirm({
      message: 'Auto-publish [post]-tagged drafts without manual approval?',
      initialValue: Boolean(profile?.auto_publish),
    })
    if (p.isCancel(autoPub)) return

    const platforms = await p.multiselect({
      message: 'Default platforms:',
      options: PLATFORMS.map((pl) => ({ value: pl, label: pl })),
      initialValues: (profile?.default_platforms as Platform[]) ?? ['linkedin'],
      required: true,
    })
    if (p.isCancel(platforms)) return

    await ctx.supabase
      .from('profiles')
      .update({ auto_publish: autoPub, default_platforms: platforms })
      .eq('id', ctx.userId)
    console.log(theme.success('Saved configuration.'))
    return
  }

  if (action === 'get') {
    const { data: profile } = await ctx.supabase
      .from('profiles')
      .select('default_platforms, auto_publish')
      .eq('id', ctx.userId)
      .single()

    if (key === 'auto_publish') {
      console.log(String(profile?.auto_publish ?? false))
    } else if (key === 'default_platforms') {
      console.log(((profile?.default_platforms as string[]) ?? []).join(','))
    } else if (key === 'mode') {
      const repo = await getCurrentLinkedRepo(ctx)
      console.log(repo.mode)
    } else {
      console.log(JSON.stringify(profile))
    }
    return
  }

  if (action === 'set' && key && value !== undefined) {
    if (key === 'auto_publish') {
      await ctx.supabase
        .from('profiles')
        .update({ auto_publish: value === 'true' || value === '1' })
        .eq('id', ctx.userId)
      console.log(`${theme.success('Set')} auto_publish=${value}`)
      return
    }
    if (key === 'default_platforms') {
      const list = value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      for (const item of list) {
        if (!(PLATFORMS as readonly string[]).includes(item)) {
          throw new CliError(`Invalid platform: ${item}`, EXIT_USER_ERROR)
        }
      }
      await ctx.supabase.from('profiles').update({ default_platforms: list }).eq('id', ctx.userId)
      console.log(`${theme.success('Set')} default_platforms=${list.join(',')}`)
      return
    }
    if (key === 'mode') {
      if (value !== 'tag' && value !== 'auto') {
        throw new CliError('mode must be tag or auto', EXIT_USER_ERROR)
      }
      const repo = await getCurrentLinkedRepo(ctx)
      await ctx.supabase.from('repos').update({ mode: value }).eq('id', repo.id)
      console.log(`${theme.success('Set')} mode=${value}`)
      return
    }
  }

  throw new CliError(
    'Usage: cdv config [get|set] [default_platforms|auto_publish|mode] [value]',
    EXIT_USER_ERROR,
  )
}
