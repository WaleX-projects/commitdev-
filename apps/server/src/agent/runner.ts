import { type Platform, resolvePlatforms } from '@commitdev/shared'
import type { ServiceSupabase } from '../db.ts'
import type { GitHubClient } from '../github/client.ts'
import { publishApprovedDraft } from '../publishers/index.ts'
import { findSimilarPost } from '../safety/rules.ts'
import type { LlmClient, LlmContentBlock, LlmMessage } from './llm.ts'
import { POLISH_PROMPT, REGENERATE_PROMPT, STYLE_SUMMARY_PROMPT, SYSTEM_PROMPT } from './prompts.ts'
import {
  executeAgentTool,
  TOOL_DEFINITIONS,
  type ToolContext,
  type ToolExecutionState,
} from './tools.ts'

export interface RunAgentOptions {
  db: ServiceSupabase
  llm: LlmClient
  github: GitHubClient
  questionPollMs?: number
  questionTimeoutMs?: number
  maxTurns?: number
  wallClockMs?: number
}

export async function executeAgentRun(runId: string, opts: RunAgentOptions): Promise<void> {
  const { db, llm, github } = opts
  const maxTurns = opts.maxTurns ?? 12
  const wallClockMs = opts.wallClockMs ?? 4 * 60 * 1000

  const emit = async (kind: 'status' | 'tool' | 'note', message: string) => {
    await db.from('agent_run_events').insert({
      run_id: runId,
      user_id: run.user_id,
      kind,
      message: message.slice(0, 1000),
    })
  }

  const { data: run, error: runErr } = await db
    .from('agent_runs')
    .select('*')
    .eq('id', runId)
    .single()

  if (runErr || !run) {
    throw new Error(`Run ${runId} not found`)
  }

  const { data: repo, error: repoErr } = await db
    .from('repos')
    .select('*')
    .eq('id', run.repo_id as string)
    .single()

  if (repoErr || !repo) {
    throw new Error(`Repo ${run.repo_id} not found`)
  }

  if (!repo.installation_id) {
    throw new Error(`Repository ${repo.full_name} has no GitHub App installation_id`)
  }

  const { data: profile } = await db
    .from('profiles')
    .select('*')
    .eq('id', run.user_id as string)
    .single()

  const { data: styleProfile } = await db
    .from('style_profile')
    .select('*')
    .eq('user_id', run.user_id as string)
    .maybeSingle()

  const { data: recentPostRows } = await db
    .from('posts')
    .select('platform, url, drafts!inner(final_content)')
    .eq('user_id', run.user_id as string)
    .order('published_at', { ascending: false })
    .limit(20)

  const recentPosts = (recentPostRows ?? []).map((row) => {
    const draftObj = row.drafts as unknown as { final_content: string } | null
    return {
      platform: row.platform as Platform,
      url: (row.url as string | null) ?? null,
      content: draftObj?.final_content ?? '',
    }
  })

  const shortFrom = run.sha_from ? String(run.sha_from).slice(0, 7) : 'merge-base'
  const shortTo = String(run.sha_to).slice(0, 7)
  await emit('status', `Investigating ${repo.full_name} ${shortFrom}..${shortTo}`)

  const requestedPlatforms = resolvePlatforms(
    (run.platforms as Platform[]) ?? [],
    (profile?.default_platforms as Platform[]) ?? ['linkedin'],
  )

  const toolCtx: ToolContext = {
    db,
    github,
    runId,
    userId: run.user_id as string,
    repoId: repo.id as string,
    fullName: repo.full_name as string,
    installationId: Number(repo.installation_id),
    defaultBranch: repo.default_branch as string,
    isPrivate: Boolean(repo.is_private),
    shaFrom: (run.sha_from as string | null) ?? null,
    shaTo: run.sha_to as string,
    trigger: run.trigger as 'tag' | 'auto' | 'manual',
    requestedPlatforms,
    recentPosts,
    questionPollMs: opts.questionPollMs,
    questionTimeoutMs: opts.questionTimeoutMs,
    onEvent: emit,
  }

  const state: ToolExecutionState = { questionsAsked: 0 }

  const userPrompt = [
    `Repository: ${repo.full_name} (is_private=${repo.is_private}, default_branch=${repo.default_branch})`,
    `Branch: ${run.branch ?? repo.default_branch}`,
    `Trigger: ${run.trigger}`,
    `Requested platforms: ${requestedPlatforms.join(', ')}`,
    `Style summary: ${styleProfile?.summary ? styleProfile.summary : '(none yet)'}`,
    `Initial commit messages:\n${JSON.stringify(run.commit_messages ?? [], null, 2)}`,
    'Investigate the commits and diff, ask at most 3 short clarifying questions only if needed, then call submit_drafts.',
  ].join('\n')

  const messages: LlmMessage[] = [{ role: 'user', content: userPrompt }]
  const deadline = Date.now() + wallClockMs

  for (let turn = 0; turn < maxTurns; turn++) {
    if (Date.now() > deadline) {
      throw new Error('Agent run exceeded 4 minute wall-clock limit')
    }

    const res = await llm.createMessage({
      system: SYSTEM_PROMPT,
      messages,
      tools: TOOL_DEFINITIONS,
    })

    messages.push({ role: 'assistant', content: res.content })

    const toolUses = res.content.filter(
      (b): b is Extract<LlmContentBlock, { type: 'tool_use' }> => b.type === 'tool_use',
    )

    if (toolUses.length === 0) {
      if (state.submitted) break
      messages.push({
        role: 'user',
        content: 'Please complete the task by calling submit_drafts.',
      })
      continue
    }

    const toolResults: LlmContentBlock[] = []
    for (const call of toolUses) {
      const result = await executeAgentTool(call.name, call.input, toolCtx, state)
      toolResults.push({
        type: 'tool_result',
        tool_use_id: call.id,
        content: result.content,
        is_error: result.isError,
      })
    }

    messages.push({ role: 'user', content: toolResults })

    if (state.submitted) {
      break
    }
  }

  if (!state.submitted) {
    throw new Error('Agent did not call submit_drafts within turn limit')
  }

  if (state.submitted.drafts.length === 0) {
    await db
      .from('agent_runs')
      .update({
        status: 'ready',
        skipped_reason: state.submitted.reason ?? 'Not worth posting',
        finished_at: new Date().toISOString(),
        locked_at: null,
        locked_by: null,
      })
      .eq('id', runId)
    await emit('status', `Skipped: ${state.submitted.reason ?? 'Not worth posting'}`)
    return
  }

  await db.from('agent_runs').update({ status: 'drafting' }).eq('id', runId)
  await emit('status', `Drafting ${state.submitted.drafts.length} post(s)`)

  const isSuggestion = run.trigger === 'auto'
  const insertedDraftIds: string[] = []

  for (const draft of state.submitted.drafts) {
    const similar = findSimilarPost(draft.content, recentPosts, 0.6)
    if (similar) {
      await emit(
        'note',
        `Duplicate-story warning (${Math.round(similar.similarity * 100)}% similar to ${similar.url ?? 'a recent post'})`,
      )
    }

    const { data: inserted, error: insErr } = await db
      .from('drafts')
      .insert({
        run_id: runId,
        user_id: run.user_id,
        repo_id: repo.id,
        platform: draft.platform,
        title: draft.title ?? null,
        original_content: draft.content,
        final_content: draft.content,
        is_suggestion: isSuggestion,
        status: 'draft',
      })
      .select('id')
      .single()

    if (insErr || !inserted) {
      throw new Error(`Failed to save draft: ${insErr?.message ?? 'unknown'}`)
    }
    insertedDraftIds.push(inserted.id as string)
  }

  // Auto-publish ONLY for trigger='tag' when profile.auto_publish=true and never for is_suggestion
  if (profile?.auto_publish === true && run.trigger === 'tag' && !isSuggestion) {
    for (const draftId of insertedDraftIds) {
      await db
        .from('drafts')
        .update({ status: 'approved' })
        .eq('id', draftId)
        .eq('is_suggestion', false)
      await publishApprovedDraft(draftId)
    }
  }

  await db
    .from('agent_runs')
    .update({
      status: 'ready',
      finished_at: new Date().toISOString(),
      locked_at: null,
      locked_by: null,
    })
    .eq('id', runId)

  await emit('status', 'Drafts ready')
}

function parseJsonFromLlm(text: string): { title?: string | null; content: string } {
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/```\s*$/, '')
    .trim()
  const parsed = JSON.parse(cleaned) as { title?: string | null; content: string }
  if (!parsed || typeof parsed.content !== 'string') {
    throw new Error('Model returned invalid draft JSON')
  }
  return parsed
}

export async function regenerateDraftWithLlm(params: {
  llm: LlmClient
  platform: Platform
  previousContent: string
  previousTitle: string | null
  commitMessages: unknown
  note?: string
}): Promise<{ title: string | null; content: string }> {
  const prompt = [
    `Platform: ${params.platform}`,
    `Commit context: ${JSON.stringify(params.commitMessages)}`,
    `Previous title: ${params.previousTitle ?? '(none)'}`,
    `Previous draft:\n${params.previousContent}`,
    params.note ? `Developer feedback: ${params.note}` : 'Create a fresh alternative angle.',
  ].join('\n\n')

  const res = await params.llm.createMessage({
    system: REGENERATE_PROMPT,
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 2048,
  })

  const text = res.content
    .filter((b): b is Extract<LlmContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n')

  const parsed = parseJsonFromLlm(text)
  return { title: parsed.title ?? null, content: parsed.content }
}

export async function polishDraftWithLlm(params: {
  llm: LlmClient
  platform: Platform
  text: string
  title?: string
}): Promise<{ title: string | null; content: string }> {
  const prompt = [
    `Platform: ${params.platform}`,
    params.title ? `Title: ${params.title}` : null,
    `Rough text:\n${params.text}`,
  ]
    .filter(Boolean)
    .join('\n\n')

  const res = await params.llm.createMessage({
    system: POLISH_PROMPT,
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 2048,
  })

  const text = res.content
    .filter((b): b is Extract<LlmContentBlock, { type: 'text' }> => b.type === 'text')
    .map((b) => b.text)
    .join('\n')

  const parsed = parseJsonFromLlm(text)
  return { title: parsed.title ?? params.title ?? null, content: parsed.content }
}

export async function updateStyleProfileFromEdit(params: {
  db: ServiceSupabase
  llm: LlmClient
  userId: string
  originalContent: string
  finalContent: string
}): Promise<void> {
  const { db, llm, userId, originalContent, finalContent } = params
  const { data: existing } = await db
    .from('style_profile')
    .select('summary, examples')
    .eq('user_id', userId)
    .maybeSingle()

  const prevExamples = Array.isArray(existing?.examples) ? (existing.examples as string[]) : []
  const nextExamples = [...prevExamples, finalContent].slice(-10)

  let nextSummary = (existing?.summary as string) ?? ''
  if (originalContent !== finalContent) {
    const res = await llm.createMessage({
      system: STYLE_SUMMARY_PROMPT,
      messages: [
        {
          role: 'user',
          content: [
            `Existing style summary: ${nextSummary || '(empty)'}`,
            `Original AI draft:\n${originalContent}`,
            `Developer final edited version:\n${finalContent}`,
          ].join('\n\n'),
        },
      ],
      maxTokens: 300,
    })

    const text = res.content
      .filter((b): b is Extract<LlmContentBlock, { type: 'text' }> => b.type === 'text')
      .map((b) => b.text)
      .join(' ')
      .trim()

    if (text) {
      nextSummary = text.split(/\s+/).slice(0, 120).join(' ')
    }
  }

  await db.from('style_profile').upsert({
    user_id: userId,
    summary: nextSummary,
    examples: nextExamples,
    updated_at: new Date().toISOString(),
  })
}
