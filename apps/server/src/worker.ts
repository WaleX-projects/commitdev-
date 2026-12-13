import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { BedrockLlmClient, type LlmClient } from './agent/llm.ts'
import { executeAgentRun } from './agent/runner.ts'
import { getServiceSupabase } from './db.ts'
import { getEnv } from './env.ts'
import { GitHubClient } from './github/client.ts'
import { logger } from './logger.ts'
import { publishApprovedDraft } from './publishers/index.ts'
import { scanSecrets } from './safety/secrets.ts'

export interface WorkerOptions {
  workerId?: string
  concurrency?: number
  llm?: LlmClient
  github?: GitHubClient
}

export class AgentWorker {
  private readonly workerId: string
  private readonly concurrency: number
  private readonly github: GitHubClient
  private llm: LlmClient | null
  private stopping = false
  private activeRuns = new Set<Promise<void>>()
  private pollTimer: ReturnType<typeof setInterval> | null = null
  private requeueTimer: ReturnType<typeof setInterval> | null = null
  private schedulerTimer: ReturnType<typeof setInterval> | null = null

  constructor(opts: WorkerOptions = {}) {
    const env = getEnv()
    this.workerId = opts.workerId ?? `worker-${randomUUID().slice(0, 8)}`
    this.concurrency = opts.concurrency ?? env.WORKER_CONCURRENCY
    this.github = opts.github ?? new GitHubClient()
    this.llm = opts.llm ?? null
  }

  private getLlm(): LlmClient {
    if (!this.llm) {
      this.llm = new BedrockLlmClient()
    }
    return this.llm
  }

  async start(): Promise<void> {
    logger.info('Worker starting', { workerId: this.workerId, concurrency: this.concurrency })
    await this.requeueStale()

    this.pollTimer = setInterval(() => {
      void this.tickClaim()
    }, 2000)

    this.requeueTimer = setInterval(() => {
      void this.requeueStale()
    }, 5 * 60_000)

    this.schedulerTimer = setInterval(() => {
      void this.tickScheduler()
    }, 30_000)

    void this.tickClaim()
    void this.tickScheduler()
  }

  async stop(timeoutMs = 30_000): Promise<void> {
    this.stopping = true
    if (this.pollTimer) clearInterval(this.pollTimer)
    if (this.requeueTimer) clearInterval(this.requeueTimer)
    if (this.schedulerTimer) clearInterval(this.schedulerTimer)

    if (this.activeRuns.size > 0) {
      logger.info('Waiting for in-flight runs to finish', {
        count: this.activeRuns.size,
      })
      await Promise.race([Promise.allSettled([...this.activeRuns]), sleep(timeoutMs)])
    }

    if (this.activeRuns.size > 0) {
      const db = getServiceSupabase()
      await db
        .from('agent_runs')
        .update({ status: 'queued', locked_at: null, locked_by: null })
        .eq('locked_by', this.workerId)
        .in('status', ['investigating', 'drafting'])
    }
    logger.info('Worker stopped', { workerId: this.workerId })
  }

  private async requeueStale(): Promise<void> {
    try {
      const db = getServiceSupabase()
      const { data, error } = await db.rpc('requeue_stale_runs', {
        p_older_than: '10 minutes',
      })
      if (error) {
        logger.warn('requeue_stale_runs failed', { error: error.message })
      } else if (typeof data === 'number' && data > 0) {
        logger.info('Requeued stale runs', { count: data })
      }
    } catch (err) {
      logger.warn('requeueStale exception', {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  private async tickClaim(): Promise<void> {
    if (this.stopping) return
    const db = getServiceSupabase()

    while (!this.stopping && this.activeRuns.size < this.concurrency) {
      const { data, error } = await db.rpc('claim_next_run', { p_worker: this.workerId })
      if (error) {
        logger.warn('claim_next_run failed', { error: error.message })
        return
      }
      const rows = Array.isArray(data) ? data : data ? [data] : []
      const run = rows[0] as { id: string; user_id: string } | undefined
      if (!run) return

      const p = this.processRun(run.id, run.user_id).finally(() => {
        this.activeRuns.delete(p)
        if (!this.stopping) {
          void this.tickClaim()
        }
      })
      this.activeRuns.add(p)
    }
  }

  private async processRun(runId: string, userId: string): Promise<void> {
    const db = getServiceSupabase()
    try {
      await executeAgentRun(runId, {
        db,
        llm: this.getLlm(),
        github: this.github,
      })
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err)
      const safeMsg = scanSecrets(rawMsg).redacted.slice(0, 2000)
      logger.error('Agent run failed', { runId, userId, error: safeMsg })

      await db
        .from('agent_runs')
        .update({
          status: 'failed',
          error: safeMsg,
          finished_at: new Date().toISOString(),
          locked_at: null,
          locked_by: null,
        })
        .eq('id', runId)

      await db.from('agent_run_events').insert({
        run_id: runId,
        user_id: userId,
        kind: 'status',
        message: `Failed: ${safeMsg}`,
      })
    }
  }

  async tickScheduler(): Promise<void> {
    if (this.stopping) return
    try {
      const db = getServiceSupabase()
      const nowIso = new Date().toISOString()
      const { data: dueDrafts, error } = await db
        .from('drafts')
        .select('id, is_suggestion')
        .eq('status', 'approved')
        .or(`scheduled_at.is.null,scheduled_at.lte.${nowIso}`)
        .limit(20)

      if (error) {
        logger.warn('Scheduler query failed', { error: error.message })
        return
      }

      for (const draft of dueDrafts ?? []) {
        await publishApprovedDraft(draft.id as string)
      }
    } catch (err) {
      logger.warn('Scheduler tick exception', {
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }
}
