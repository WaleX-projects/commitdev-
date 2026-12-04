import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { type Platform, parseCommitTags, resolvePlatforms } from '@commitdev/shared'
import { createCliSupabase, getAuthenticatedContext } from '../client.ts'
import { getConfigDir, loadSession } from '../config.ts'
import { getCommitMessages, getGitRoot, getOriginRemote, parseGitHubRemote } from '../git.ts'

function logHook(message: string): void {
  try {
    const dir = getConfigDir()
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 })
    appendFileSync(join(dir, 'hook.log'), `${new Date().toISOString()} ${message}\n`, 'utf8')
  } catch {
    // Never throw in hook
  }
}

function notifyTerminal(line: string): void {
  try {
    if (process.platform !== 'win32' && existsSync('/dev/tty')) {
      const fd = openSync('/dev/tty', 'w')
      writeSync(fd, `\n${line}\n`)
      closeSync(fd)
    }
  } catch {
    // Best-effort notice
  }
}

export async function cmdHookPush(opts: {
  localSha?: string
  remoteSha?: string
  ref?: string
}): Promise<void> {
  try {
    if (!opts.localSha || /^0+$/.test(opts.localSha)) return
    if (opts.ref && !opts.ref.startsWith('refs/heads/')) return

    const session = loadSession()
    if (!session?.refresh_token) {
      logHook('skipped: no session')
      return
    }

    const root = getGitRoot()
    if (!root) return
    const remote = getOriginRemote(root)
    const parsedRepo = remote ? parseGitHubRemote(remote) : null
    if (!parsedRepo) return

    const ctx = await getAuthenticatedContext()
    const { data: repo } = await ctx.supabase
      .from('repos')
      .select('id, mode, paused')
      .eq('user_id', ctx.userId)
      .eq('full_name', parsedRepo.fullName)
      .maybeSingle()

    if (!repo) {
      logHook(`skipped: repo ${parsedRepo.fullName} not linked`)
      return
    }
    if (repo.paused) {
      logHook(`skipped: repo ${parsedRepo.fullName} paused`)
      return
    }

    const shaFrom = opts.remoteSha && !/^0+$/.test(opts.remoteSha) ? opts.remoteSha : null
    const messages = getCommitMessages(root, shaFrom, opts.localSha)
    const parsedTags = parseCommitTags(messages)

    let trigger: 'tag' | 'auto' | null = null
    if (parsedTags.triggered) {
      trigger = 'tag'
    } else if (repo.mode === 'auto') {
      trigger = 'auto'
    }
    if (!trigger) return

    const { data: profile } = await ctx.supabase
      .from('profiles')
      .select('default_platforms')
      .eq('id', ctx.userId)
      .maybeSingle()

    const platforms = resolvePlatforms(
      parsedTags.platforms,
      (profile?.default_platforms as Platform[]) ?? ['linkedin'],
    )

    const branch = opts.ref?.startsWith('refs/heads/')
      ? opts.ref.slice('refs/heads/'.length)
      : 'main'

    const { data: inserted, error } = await ctx.supabase
      .from('agent_runs')
      .insert({
        user_id: ctx.userId,
        repo_id: repo.id,
        trigger,
        sha_from: shaFrom,
        sha_to: opts.localSha,
        branch,
        commit_messages: messages,
        platforms,
        status: 'queued',
      })
      .select('id')
      .maybeSingle()

    if (error && error.code !== '23505') {
      logHook(`insert failed: ${error.message}`)
      return
    }

    if (!inserted?.id) return
    const runId = inserted.id as string

    // Best-effort subscribe up to 2 minutes for question or ready draft
    const client = createCliSupabase(ctx.accessToken)
    await new Promise<void>((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        void client.removeChannel(channel)
        resolve()
      }
      const timer = setTimeout(finish, 120_000)

      const channel = client
        .channel(`hook-${runId}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'agent_runs', filter: `id=eq.${runId}` },
          (payload) => {
            const status = (payload.new as { status?: string }).status
            if (status === 'waiting_for_user') {
              notifyTerminal('commitdev: question waiting. Run `cdv`')
              clearTimeout(timer)
              finish()
            } else if (status === 'ready') {
              notifyTerminal('commitdev: draft ready. Run `cdv`')
              clearTimeout(timer)
              finish()
            } else if (status === 'failed' || status === 'cancelled') {
              clearTimeout(timer)
              finish()
            }
          },
        )
        .subscribe()
    })
  } catch (err) {
    logHook(`hook error: ${err instanceof Error ? err.message : String(err)}`)
  }
}
