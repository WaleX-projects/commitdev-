import * as p from '@clack/prompts'
import { CliError, getAuthenticatedContext, serverRequest } from '../client.ts'
import { EXIT_USER_ERROR } from '../config.ts'
import { theme } from '../theme.ts'
import { editTextInteractive, ensureTty, resolveUniquePrefix } from '../utils.ts'

interface DraftRow {
  id: string
  platform: string
  title: string | null
  final_content: string
  status: string
  is_suggestion: boolean
  created_at: string
  error: string | null
}

async function selectDraft(idPrefix?: string, statuses: string[] = ['draft']): Promise<DraftRow> {
  const ctx = await getAuthenticatedContext()
  const { data } = await ctx.supabase
    .from('drafts')
    .select('id, platform, title, final_content, status, is_suggestion, created_at, error')
    .eq('user_id', ctx.userId)
    .in('status', statuses)
    .order('created_at', { ascending: false })
    .limit(50)

  const list = (data ?? []) as DraftRow[]
  if (list.length === 0) {
    throw new CliError('No matching drafts found.', EXIT_USER_ERROR)
  }

  if (idPrefix) {
    return resolveUniquePrefix(list, idPrefix, 'draft')
  }
  if (list.length === 1) {
    return list[0]!
  }

  ensureTty('Multiple drafts exist; pass an ID prefix or run in a terminal.')
  const chosen = await p.select({
    message: 'Select a draft:',
    options: list.map((d) => ({
      value: d.id,
      label: `[${d.platform}] ${d.id.slice(0, 8)} — ${d.final_content.replace(/\s+/g, ' ').slice(0, 60)}`,
    })),
  })
  if (p.isCancel(chosen)) {
    throw new CliError('Cancelled.', EXIT_USER_ERROR)
  }
  return list.find((d) => d.id === chosen)!
}

export async function cmdDrafts(all: boolean, jsonFlag: boolean): Promise<void> {
  const ctx = await getAuthenticatedContext()
  let query = ctx.supabase
    .from('drafts')
    .select('id, platform, title, final_content, status, is_suggestion, created_at, error')
    .eq('user_id', ctx.userId)
    .order('created_at', { ascending: false })
    .limit(50)

  if (!all) {
    query = query.eq('status', 'draft')
  }
  const { data } = await query
  const rows = (data ?? []) as DraftRow[]

  if (jsonFlag) {
    console.log(JSON.stringify({ drafts: rows }))
    return
  }

  if (rows.length === 0) {
    console.log(theme.muted('No drafts found.'))
    return
  }

  for (const d of rows) {
    const preview = d.final_content.replace(/\s+/g, ' ').slice(0, 72)
    console.log(
      `${theme.mint(d.id.slice(0, 8))} ${theme.accent(d.platform.padEnd(8))} ${theme.dim(d.status.padEnd(10))} ${preview}`,
    )
    if (d.status === 'failed' && d.error) {
      console.log(`  ${theme.error(d.error)}`)
    }
  }
}

export async function cmdApprove(idPrefix?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const draft = await selectDraft(idPrefix, ['draft', 'failed'])

  const spin = p.spinner()
  spin.start(`Approving ${draft.platform} draft ${draft.id.slice(0, 8)}...`)

  let res: { draft: DraftRow }
  try {
    res = await serverRequest<{ draft: DraftRow }>(`/drafts/${draft.id}/approve`, {
      method: 'POST',
      accessToken: ctx.accessToken,
    })
  } catch (err) {
    spin.stop(theme.error('Approval blocked.'))
    throw err
  }

  if (res.draft.status === 'published') {
    const { data: post } = await ctx.supabase
      .from('posts')
      .select('url')
      .eq('draft_id', draft.id)
      .maybeSingle()
    spin.stop(`${theme.success('Published!')} ${post?.url ? theme.accent(String(post.url)) : ''}`)
    return
  }

  if (res.draft.status === 'failed') {
    spin.stop(`${theme.error('Publish failed:')} ${res.draft.error ?? 'unknown error'}`)
    throw new CliError(res.draft.error ?? 'Publish failed', EXIT_USER_ERROR)
  }

  if (res.draft.status === 'approved') {
    spin.stop(`${theme.success('Approved')} (scheduled for publishing).`)
    return
  }

  spin.message('Publishing...')
  const deadline = Date.now() + 60_000
  while (Date.now() < deadline) {
    await Bun.sleep(1500)
    const { data: latest } = await ctx.supabase
      .from('drafts')
      .select('status, error')
      .eq('id', draft.id)
      .single()

    if (latest?.status === 'published') {
      const { data: post } = await ctx.supabase
        .from('posts')
        .select('url')
        .eq('draft_id', draft.id)
        .maybeSingle()
      spin.stop(`${theme.success('Published!')} ${post?.url ? theme.accent(String(post.url)) : ''}`)
      return
    }
    if (latest?.status === 'failed') {
      spin.stop(`${theme.error('Publish failed:')} ${latest.error ?? 'unknown error'}`)
      throw new CliError(String(latest.error ?? 'Publish failed'), EXIT_USER_ERROR)
    }
  }
  spin.stop(theme.warning('Still publishing in background.'))
}

export async function cmdEdit(idPrefix?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const draft = await selectDraft(idPrefix, ['draft'])
  const edited = await editTextInteractive(draft.final_content)
  if (edited === null || edited === draft.final_content) {
    console.log(theme.muted('No changes made.'))
    return
  }
  const { error } = await ctx.supabase
    .from('drafts')
    .update({ final_content: edited })
    .eq('id', draft.id)

  if (error) throw new CliError(error.message, EXIT_USER_ERROR)
  console.log(`${theme.success('Updated')} draft ${theme.mint(draft.id.slice(0, 8))}.`)
}

export async function cmdRedo(idPrefix?: string, note?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const draft = await selectDraft(idPrefix, ['draft'])
  const spin = p.spinner()
  spin.start('Regenerating draft...')
  const res = await serverRequest<{ draft: DraftRow }>(`/drafts/${draft.id}/regenerate`, {
    method: 'POST',
    accessToken: ctx.accessToken,
    body: { note },
  })
  spin.stop(`${theme.success('Created')} new draft ${theme.mint(res.draft.id.slice(0, 8))}`)
  console.log(`\n${res.draft.final_content}\n`)
}

export async function cmdSkip(idPrefix?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const draft = await selectDraft(idPrefix, ['draft'])
  const { error } = await ctx.supabase
    .from('drafts')
    .update({ status: 'rejected' })
    .eq('id', draft.id)

  if (error) throw new CliError(error.message, EXIT_USER_ERROR)
  console.log(`${theme.muted('Skipped')} draft ${theme.mint(draft.id.slice(0, 8))}.`)
}

export async function cmdAnswer(idPrefix?: string): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const { data } = await ctx.supabase
    .from('agent_questions')
    .select('id, question, options, allow_free_text')
    .eq('user_id', ctx.userId)
    .eq('status', 'pending')
    .order('created_at', { ascending: true })

  const list = (data ?? []) as Array<{
    id: string
    question: string
    options: string[] | null
    allow_free_text: boolean
  }>
  if (list.length === 0) {
    console.log(theme.muted('No pending questions.'))
    return
  }

  const q = idPrefix
    ? resolveUniquePrefix(list, idPrefix, 'question')
    : list.length === 1
      ? list[0]!
      : await (async () => {
          ensureTty()
          const chosen = await p.select({
            message: 'Select a question:',
            options: list.map((item) => ({ value: item.id, label: item.question })),
          })
          if (p.isCancel(chosen)) throw new CliError('Cancelled.', EXIT_USER_ERROR)
          return list.find((item) => item.id === chosen)!
        })()

  ensureTty('Answering questions requires an interactive terminal.')
  let answer: string | symbol
  if (q.options && q.options.length > 0) {
    const opts = q.options.map((o) => ({ value: o, label: o }))
    if (q.allow_free_text) {
      opts.push({ value: '__custom__', label: 'Write a custom answer...' })
    }
    opts.push({ value: '__skip__', label: 'Skip question' })
    const sel = await p.select({ message: q.question, options: opts })
    if (p.isCancel(sel) || sel === '__skip__') {
      await ctx.supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', q.id)
      console.log(theme.muted('Skipped question.'))
      return
    }
    if (sel === '__custom__') {
      answer = await p.text({ message: 'Your answer:' })
    } else {
      answer = sel
    }
  } else {
    answer = await p.text({ message: q.question, placeholder: 'Leave empty or Esc to skip' })
  }

  if (p.isCancel(answer) || !String(answer).trim()) {
    await ctx.supabase.from('agent_questions').update({ status: 'skipped' }).eq('id', q.id)
    console.log(theme.muted('Skipped question.'))
    return
  }

  await ctx.supabase
    .from('agent_questions')
    .update({
      status: 'answered',
      answer: String(answer).trim(),
      answered_at: new Date().toISOString(),
    })
    .eq('id', q.id)

  console.log(`${theme.success('Answered')} question ${theme.mint(q.id.slice(0, 8))}.`)
}

export async function cmdPosts(limit: number, jsonFlag: boolean): Promise<void> {
  const ctx = await getAuthenticatedContext()
  const { data } = await ctx.supabase
    .from('posts')
    .select('id, platform, url, published_at')
    .eq('user_id', ctx.userId)
    .order('published_at', { ascending: false })
    .limit(limit)

  const rows = (data ?? []) as Array<{
    id: string
    platform: string
    url: string | null
    published_at: string
  }>

  if (jsonFlag) {
    console.log(JSON.stringify({ posts: rows }))
    return
  }

  if (rows.length === 0) {
    console.log(theme.muted('No published posts yet.'))
    return
  }

  for (const post of rows) {
    console.log(
      `${theme.mint(post.id.slice(0, 8))} ${theme.accent(post.platform.padEnd(8))} ${theme.muted(post.published_at.slice(0, 10))} ${post.url ?? ''}`,
    )
  }
}
