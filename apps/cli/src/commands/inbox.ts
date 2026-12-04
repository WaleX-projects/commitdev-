import * as p from '@clack/prompts'
import { PLATFORMS, type Platform } from '@commitdev/shared'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import { EXIT_USER_ERROR, loadSession } from '../config.ts'
import { computeCommitRange, getGitRoot } from '../git.ts'
import { theme } from '../theme.ts'
import {
  editTextInteractive,
  ensureTty,
  getCurrentRepoFullName,
  parseScheduleTime,
} from '../utils.ts'
import { cmdLogin } from './auth.ts'
import { cmdSnap } from './snap.ts'

export async function cmdInbox(): Promise<void> {
  ensureTty('`cdv` inbox requires an interactive terminal. Use `cdv drafts --json` for scripts.')

  if (!loadSession()?.refresh_token) {
    await cmdLogin()
  }

  const ctx = await getAuthenticatedContext()
  const fullName = getCurrentRepoFullName()
  let repoIdFilter: string | null = null
  if (fullName) {
    const { data: repo } = await ctx.supabase
      .from('repos')
      .select('id')
      .eq('user_id', ctx.userId)
      .eq('full_name', fullName)
      .maybeSingle()
    if (repo) repoIdFilter = repo.id as string
  }

  p.intro(`${theme.accent('cdv')} inbox${fullName ? ` — ${theme.mint(fullName)}` : ''}`)

  while (true) {
    // 1. Check pending questions
    const { data: questions } = await ctx.supabase
      .from('agent_questions')
      .select('id, question, options, allow_free_text, run_id')
      .eq('user_id', ctx.userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: true })
      .limit(10)

    if (questions && questions.length > 0) {
      const q = questions[0]! as {
        id: string
        question: string
        options: string[] | null
        allow_free_text: boolean
      }
      if (q.options && q.options.length > 0) {
        const opts = q.options.map((o) => ({ value: o, label: o }))
        if (q.allow_free_text) opts.push({ value: '__custom__', label: 'Write custom answer...' })
        opts.push({ value: '__skip__', label: 'Skip' })
        const sel = await p.select({ message: q.question, options: opts })
        if (p.isCancel(sel)) break
        if (sel === '__skip__') {
          await ctx.supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', q.id)
        } else {
          const ans = sel === '__custom__' ? await p.text({ message: 'Your answer:' }) : sel
          if (p.isCancel(ans) || !String(ans).trim()) {
            await ctx.supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', q.id)
          } else {
            await ctx.supabase
              .from('agent_questions')
              .update({
                status: 'answered',
                answer: String(ans).trim(),
                answered_at: new Date().toISOString(),
              })
              .eq('id', q.id)
          }
        }
      } else {
        const ans = await p.text({
          message: q.question,
          placeholder: 'Enter answer (or Esc to skip)',
        })
        if (p.isCancel(ans)) {
          await ctx.supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', q.id)
        } else if (!ans.trim()) {
          await ctx.supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', q.id)
        } else {
          await ctx.supabase
            .from('agent_questions')
            .update({
              status: 'answered',
              answer: ans.trim(),
              answered_at: new Date().toISOString(),
            })
            .eq('id', q.id)
        }
      }
      continue
    }

    // 2. Check pending drafts
    let draftQuery = ctx.supabase
      .from('drafts')
      .select('id, run_id, platform, title, final_content, is_suggestion, scheduled_at')
      .eq('user_id', ctx.userId)
      .eq('status', 'draft')
      .order('created_at', { ascending: true })
      .limit(1)

    if (repoIdFilter) {
      draftQuery = draftQuery.eq('repo_id', repoIdFilter)
    }
    const { data: draftRows } = await draftQuery

    if (draftRows && draftRows.length > 0) {
      const draft = draftRows[0]! as {
        id: string
        run_id: string
        platform: string
        title: string | null
        final_content: string
        is_suggestion: boolean
      }

      const [{ data: mediaRows }, { data: noteEvents }] = await Promise.all([
        ctx.supabase.from('media').select('storage_path, type').eq('draft_id', draft.id),
        ctx.supabase
          .from('agent_run_events')
          .select('message')
          .eq('run_id', draft.run_id)
          .eq('kind', 'note'),
      ])

      console.log('')
      console.log(
        `${theme.accent(draft.platform.toUpperCase())} ${theme.mint(draft.id.slice(0, 8))}${draft.is_suggestion ? theme.muted(' (suggested)') : ''}`,
      )
      if (draft.title) console.log(theme.primary(draft.title))
      console.log(theme.dim('─'.repeat(60)))
      console.log(draft.final_content)
      console.log(theme.dim('─'.repeat(60)))
      if (mediaRows && mediaRows.length > 0) {
        console.log(
          `${theme.muted('Media:')} ${mediaRows.map((m) => String(m.storage_path).split('/').pop()).join(', ')}`,
        )
      }
      for (const n of noteEvents ?? []) {
        console.log(`${theme.warning('Warning:')} ${n.message}`)
      }

      const action = await p.select({
        message: 'Action:',
        options: [
          { value: 'approve', label: 'Approve & publish' },
          { value: 'edit', label: 'Edit' },
          { value: 'redo', label: 'Regenerate' },
          { value: 'snap', label: 'Attach image (snap)' },
          { value: 'schedule', label: 'Schedule' },
          { value: 'skip', label: 'Skip (reject)' },
          { value: 'quit', label: 'Quit (q)' },
        ],
      })

      if (p.isCancel(action) || action === 'quit') break

      if (action === 'approve') {
        const spin = p.spinner()
        spin.start('Publishing...')
        try {
          const res = await serverRequest<{ draft: { status: string; error?: string } }>(
            `/drafts/${draft.id}/approve`,
            { method: 'POST', accessToken: ctx.accessToken },
          )
          if (res.draft.status === 'published') {
            spin.stop(theme.success('Published!'))
          } else if (res.draft.status === 'failed') {
            spin.stop(`${theme.error('Failed:')} ${res.draft.error ?? 'unknown'}`)
          } else {
            spin.stop(theme.success('Approved.'))
          }
        } catch (err) {
          spin.stop(theme.error(err instanceof Error ? err.message : String(err)))
        }
      } else if (action === 'edit') {
        const edited = await editTextInteractive(draft.final_content)
        if (edited !== null && edited !== draft.final_content) {
          await ctx.supabase.from('drafts').update({ final_content: edited }).eq('id', draft.id)
          p.log.success('Updated draft.')
        }
      } else if (action === 'redo') {
        const note = await p.text({
          message: 'Optional feedback note:',
          placeholder: 'Leave empty for a fresh angle',
        })
        if (!p.isCancel(note)) {
          const spin = p.spinner()
          spin.start('Regenerating...')
          await serverRequest(`/drafts/${draft.id}/regenerate`, {
            method: 'POST',
            accessToken: ctx.accessToken,
            body: { note: note.trim() || undefined },
          })
          spin.stop(theme.success('Regenerated.'))
        }
      } else if (action === 'snap') {
        await cmdSnap(undefined, draft.id)
      } else if (action === 'schedule') {
        const when = await p.text({
          message: 'When? (e.g. "tomorrow 9am", "in 2h", or ISO timestamp)',
        })
        if (!p.isCancel(when)) {
          const dt = parseScheduleTime(when)
          if (!dt) {
            p.log.error('Could not parse schedule time.')
          } else {
            await ctx.supabase
              .from('drafts')
              .update({ scheduled_at: dt.toISOString() })
              .eq('id', draft.id)
            await serverRequest(`/drafts/${draft.id}/approve`, {
              method: 'POST',
              accessToken: ctx.accessToken,
            })
            p.log.success(`Scheduled for ${dt.toLocaleString()}.`)
          }
        }
      } else if (action === 'skip') {
        await ctx.supabase.from('drafts').update({ status: 'rejected' }).eq('id', draft.id)
        p.log.info('Skipped draft.')
      }
      continue
    }

    // 3. Check active runs
    const { data: activeRuns } = await ctx.supabase
      .from('agent_runs')
      .select('id, status')
      .eq('user_id', ctx.userId)
      .in('status', ['queued', 'investigating', 'waiting_for_user', 'drafting'])
      .order('created_at', { ascending: false })
      .limit(1)

    if (activeRuns && activeRuns.length > 0) {
      const run = activeRuns[0]! as { id: string; status: string }
      const spin = p.spinner()
      spin.start(`Agent working (${run.status})...`)

      await new Promise<void>((resolve) => {
        const ch = ctx.supabase
          .channel(`inbox-run-${run.id}`)
          .on(
            'postgres_changes',
            {
              event: 'INSERT',
              schema: 'public',
              table: 'agent_run_events',
              filter: `run_id=eq.${run.id}`,
            },
            (payload) => {
              const msg = (payload.new as { message?: string }).message
              if (msg) spin.message(msg)
            },
          )
          .on(
            'postgres_changes',
            { event: 'UPDATE', schema: 'public', table: 'agent_runs', filter: `id=eq.${run.id}` },
            (payload) => {
              const st = (payload.new as { status?: string }).status
              if (
                st === 'waiting_for_user' ||
                st === 'ready' ||
                st === 'failed' ||
                st === 'cancelled'
              ) {
                clearTimeout(timer)
                void ctx.supabase.removeChannel(ch)
                resolve()
              }
            },
          )
          .subscribe()

        const timer = setTimeout(() => {
          void ctx.supabase.removeChannel(ch)
          resolve()
        }, 15_000)
      })
      spin.stop('Updated.')
      continue
    }

    p.outro(theme.success('All caught up.'))
    break
  }
}

export async function cmdPost(opts: { platform?: string; range?: string }): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const root = getGitRoot()
  const fullName = getCurrentRepoFullName()
  if (!root || !fullName) {
    throw new CliError('Run `cdv post` inside a linked GitHub repository.', EXIT_USER_ERROR)
  }

  const { data: repo } = await ctx.supabase
    .from('repos')
    .select('id, default_branch')
    .eq('user_id', ctx.userId)
    .eq('full_name', fullName)
    .maybeSingle()

  if (!repo) {
    throw new CliError(`Repository ${fullName} is not linked. Run \`cdv init\`.`, EXIT_USER_ERROR)
  }

  let shaFrom: string | undefined
  let shaTo: string
  let branch: string | undefined

  if (opts.range) {
    const parts = opts.range.split('..')
    if (parts.length === 2 && parts[0] && parts[1]) {
      shaFrom = parts[0]
      shaTo = parts[1]
    } else {
      shaTo = opts.range
    }
  } else {
    const computed = computeCommitRange(root, repo.default_branch as string)
    shaFrom = computed.shaFrom ?? undefined
    shaTo = computed.shaTo
    branch = computed.branch
  }

  let platforms: Platform[] | undefined
  if (opts.platform) {
    platforms = opts.platform
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean) as Platform[]
    for (const pl of platforms) {
      if (!(PLATFORMS as readonly string[]).includes(pl)) {
        throw new CliError(`Invalid platform: ${pl}`, EXIT_USER_ERROR)
      }
    }
  }

  const spin = p.spinner()
  spin.start('Queueing agent run...')
  const res = await serverRequest<{ run: { id: string } }>('/runs/trigger', {
    method: 'POST',
    accessToken: ctx.accessToken,
    body: {
      repo_id: repo.id,
      sha_from: shaFrom,
      sha_to: shaTo,
      branch,
      platforms,
      trigger: 'manual',
    },
  })
  spin.stop(`${theme.success('Queued')} run ${theme.mint(res.run.id.slice(0, 8))}`)

  if (process.stdin.isTTY) {
    await cmdInbox()
  }
}
