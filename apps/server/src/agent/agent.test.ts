import { describe, expect, it } from 'bun:test'
import type { LlmClient, LlmResponse } from './llm.ts'
import { executeAgentRun } from './runner.ts'

class ScriptedLlm implements LlmClient {
  private idx = 0
  public receivedToolResults: Array<{ content: string; is_error?: boolean }> = []

  constructor(private readonly turns: LlmResponse[]) {}

  async createMessage(params: {
    messages: Array<{ role: string; content: unknown }>
  }): Promise<LlmResponse> {
    const last = params.messages[params.messages.length - 1]
    if (last && Array.isArray(last.content)) {
      for (const block of last.content as Array<{
        type: string
        content?: string
        is_error?: boolean
      }>) {
        if (block.type === 'tool_result' && block.content !== undefined) {
          this.receivedToolResults.push({ content: block.content, is_error: block.is_error })
        }
      }
    }
    const turn = this.turns[this.idx++]
    if (!turn) {
      throw new Error(`ScriptedLlm ran out of turns at index ${this.idx - 1}`)
    }
    return turn
  }
}

function createAgentMockDb(
  opts: {
    trigger?: 'tag' | 'auto' | 'manual'
    autoPublish?: boolean
    questionBehavior?: 'answer' | 'skip'
  } = {},
) {
  const runs: Array<Record<string, unknown>> = [
    {
      id: 'run-1',
      user_id: 'u1',
      repo_id: 'r1',
      trigger: opts.trigger ?? 'tag',
      sha_from: 'abc1111',
      sha_to: 'def2222',
      branch: 'main',
      commit_messages: ['feat: ship fast parser [post]'],
      platforms: ['x'],
      status: 'investigating',
    },
  ]
  const repos = [
    {
      id: 'r1',
      user_id: 'u1',
      full_name: 'acme/app',
      installation_id: 99,
      default_branch: 'main',
      is_private: false,
    },
  ]
  const profiles = [{ id: 'u1', default_platforms: ['x'], auto_publish: opts.autoPublish ?? false }]
  const style_profile = [{ user_id: 'u1', summary: 'Concise technical voice', examples: [] }]
  const agent_questions: Array<Record<string, unknown>> = []
  const agent_run_events: Array<Record<string, unknown>> = []
  const drafts: Array<Record<string, unknown>> = []
  const posts: Array<Record<string, unknown>> = []

  const tables: Record<string, Array<Record<string, unknown>>> = {
    agent_runs: runs,
    repos,
    profiles,
    style_profile,
    agent_questions,
    agent_run_events,
    drafts,
    posts,
  }

  const db = {
    tables,
    from(table: string) {
      const rows = tables[table] ?? []
      const filters: Array<(r: Record<string, unknown>) => boolean> = []
      let op: 'select' | 'insert' | 'update' = 'select'
      let payload: Record<string, unknown> = {}

      const b = {
        select() {
          return b
        },
        insert(data: Record<string, unknown>) {
          op = 'insert'
          payload = data
          return b
        },
        update(data: Record<string, unknown>) {
          op = 'update'
          payload = data
          return b
        },
        eq(col: string, val: unknown) {
          filters.push((r) => r[col] === val)
          return b
        },
        order() {
          return b
        },
        limit() {
          return b
        },
        single() {
          return exec(true)
        },
        maybeSingle() {
          return exec(true)
        },
        // biome-ignore lint/suspicious/noThenProperty: mock Supabase query builder is thenable
        then(res: (v: { data: unknown; error: null }) => void) {
          res(exec(false))
        },
      }

      function exec(single: boolean) {
        if (op === 'insert') {
          const row: Record<string, unknown> = { id: `${table}-${rows.length + 1}`, ...payload }
          if (table === 'agent_questions') {
            if (opts.questionBehavior === 'skip') {
              row.status = 'skipped'
            } else {
              row.status = 'answered'
              row.answer = 'Reduced latency by 40%'
            }
          }
          rows.push(row)
          return { data: single ? row : [row], error: null }
        }
        if (op === 'update') {
          const matched = rows.filter((r) => filters.every((f) => f(r)))
          for (const r of matched) Object.assign(r, payload)
          return { data: single ? (matched[0] ?? null) : matched, error: null }
        }
        const matched = rows.filter((r) => filters.every((f) => f(r)))
        return { data: single ? (matched[0] ?? null) : matched, error: null }
      }
      return b
    },
  }

  return db
}

const fakeGithub = {
  getCommitsInRange: async () => [
    { sha: 'def2222', author: 'dev', date: '2026-01-01', message: 'feat: faster parser' },
  ],
  getCompare: async () => ({
    base_commit: 'abc1111',
    merge_base_commit: 'abc1111',
    commits: [],
    files: [{ filename: 'src/parser.ts', status: 'modified', patch: '+fast()', changes: 1 }],
  }),
  getFile: async () => 'export const fast = () => 1',
  getReadme: async () => '# Acme App',
  listPullRequestsForCommit: async () => [],
}

describe('Agent runner', () => {
  it('completes a tagged run with one answered question', async () => {
    const db = createAgentMockDb({ questionBehavior: 'answer' })
    const llm = new ScriptedLlm([
      {
        stopReason: 'tool_use',
        content: [{ type: 'tool_use', id: 't1', name: 'get_commits', input: {} }],
      },
      {
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 't2',
            name: 'ask_user',
            input: { question: 'How much faster is it?' },
          },
        ],
      },
      {
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 't3',
            name: 'submit_drafts',
            input: {
              drafts: [{ platform: 'x', content: 'Cut parser latency by 40% today.' }],
            },
          },
        ],
      },
    ])

    await executeAgentRun('run-1', {
      db: db as never,
      llm,
      github: fakeGithub as never,
      questionPollMs: 1,
    })

    expect(db.tables.agent_runs?.[0]?.status).toBe('ready')
    expect(db.tables.drafts?.length).toBe(1)
    expect(db.tables.drafts?.[0]?.is_suggestion).toBe(false)
    expect(llm.receivedToolResults[1]?.content).toBe('Reduced latency by 40%')
  })

  it('returns (no answer) when a question is skipped and refuses 4th question', async () => {
    const db = createAgentMockDb({ questionBehavior: 'skip' })
    const llm = new ScriptedLlm([
      {
        stopReason: 'tool_use',
        content: [
          { type: 'tool_use', id: 'q1', name: 'ask_user', input: { question: 'Q1?' } },
          { type: 'tool_use', id: 'q2', name: 'ask_user', input: { question: 'Q2?' } },
          { type: 'tool_use', id: 'q3', name: 'ask_user', input: { question: 'Q3?' } },
          { type: 'tool_use', id: 'q4', name: 'ask_user', input: { question: 'Q4?' } },
        ],
      },
      {
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 's1',
            name: 'submit_drafts',
            input: { drafts: [{ platform: 'x', content: 'Shipped a clean update.' }] },
          },
        ],
      },
    ])

    await executeAgentRun('run-1', {
      db: db as never,
      llm,
      github: fakeGithub as never,
      questionPollMs: 1,
    })

    expect(llm.receivedToolResults[0]?.content).toBe('(no answer)')
    expect(llm.receivedToolResults[3]?.is_error).toBe(true)
    expect(llm.receivedToolResults[3]?.content).toContain('Maximum of 3 questions')
  })

  it('handles auto run judged not worth posting', async () => {
    const db = createAgentMockDb({ trigger: 'auto' })
    const llm = new ScriptedLlm([
      {
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 's1',
            name: 'submit_drafts',
            input: { drafts: [], reason: 'Only formatting and dependency bumps' },
          },
        ],
      },
    ])

    await executeAgentRun('run-1', {
      db: db as never,
      llm,
      github: fakeGithub as never,
    })

    expect(db.tables.agent_runs?.[0]?.status).toBe('ready')
    expect(db.tables.agent_runs?.[0]?.skipped_reason).toBe('Only formatting and dependency bumps')
    expect(db.tables.drafts?.length).toBe(0)
  })

  it('bounces platform rule violations back to the model and accepts fixed draft', async () => {
    const db = createAgentMockDb()
    const llm = new ScriptedLlm([
      {
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 's1',
            name: 'submit_drafts',
            input: {
              drafts: [{ platform: 'x', content: 'Too many tags #one #two #three' }],
            },
          },
        ],
      },
      {
        stopReason: 'tool_use',
        content: [
          {
            type: 'tool_use',
            id: 's2',
            name: 'submit_drafts',
            input: {
              drafts: [{ platform: 'x', content: 'Fixed post #one #two' }],
            },
          },
        ],
      },
    ])

    await executeAgentRun('run-1', {
      db: db as never,
      llm,
      github: fakeGithub as never,
    })

    expect(llm.receivedToolResults[0]?.is_error).toBe(true)
    expect(llm.receivedToolResults[0]?.content).toContain('hashtags')
    expect(db.tables.drafts?.[0]?.final_content).toBe('Fixed post #one #two')
  })
})
