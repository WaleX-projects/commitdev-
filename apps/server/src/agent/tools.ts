import { setTimeout as sleep } from 'node:timers/promises'
import { PLATFORMS, type Platform } from '@commitdev/shared'
import { z } from 'zod'
import type { ServiceSupabase } from '../db.ts'
import type { GitHubClient } from '../github/client.ts'
import { validateDraftRules } from '../safety/rules.ts'
import { scanSecrets } from '../safety/secrets.ts'
import type { LlmToolDefinition } from './llm.ts'

export const TOOL_DEFINITIONS: LlmToolDefinition[] = [
  {
    name: 'get_commits',
    description: 'Get the list of commits in this push range (max 50).',
    input_schema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_diff',
    description:
      'Get the filtered unified diff for the push range (excludes lockfiles, dist, node_modules, binaries; truncated to 400 lines/file and 60 KB total).',
    input_schema: {
      type: 'object',
      properties: {
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional file path prefixes to filter the diff.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_file',
    description: 'Read a file from the repository at sha_to (or optional ref). Max 40 KB.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string' },
        ref: { type: 'string' },
      },
      required: ['path'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_readme',
    description: 'Read the repository README file (max 20 KB).',
    input_schema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_pull_requests',
    description: 'Get pull requests associated with the commits in this range.',
    input_schema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'get_recent_posts',
    description: 'Get the developer’s last 10 published posts to match tone and avoid repetition.',
    input_schema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'ask_user',
    description:
      'Ask the developer a short clarifying question (max 3 per run). Waits for answer or skip.',
    input_schema: {
      type: 'object',
      properties: {
        question: { type: 'string' },
        options: { type: 'array', items: { type: 'string' } },
        allow_free_text: { type: 'boolean' },
      },
      required: ['question'],
      additionalProperties: false,
    },
  },
  {
    name: 'submit_drafts',
    description:
      'Submit the final drafts (one per requested platform), or an empty array with a reason when trigger=auto and the push is not worth posting.',
    input_schema: {
      type: 'object',
      properties: {
        drafts: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              platform: { type: 'string', enum: [...PLATFORMS] },
              title: { type: 'string' },
              content: { type: 'string' },
            },
            required: ['platform', 'content'],
            additionalProperties: false,
          },
        },
        reason: {
          type: 'string',
          description: 'Required when drafts is empty (why the push was skipped).',
        },
      },
      required: ['drafts'],
      additionalProperties: false,
    },
  },
]

const GetDiffInputSchema = z.object({
  paths: z.array(z.string()).optional(),
})

const GetFileInputSchema = z.object({
  path: z.string().min(1),
  ref: z.string().min(1).optional(),
})

const AskUserInputSchema = z.object({
  question: z.string().min(1).max(500),
  options: z.array(z.string().min(1).max(200)).max(6).optional(),
  allow_free_text: z.boolean().optional().default(true),
})

const SubmitDraftsInputSchema = z
  .object({
    drafts: z.array(
      z.object({
        platform: z.enum(PLATFORMS),
        title: z.string().optional(),
        content: z.string(),
      }),
    ),
    reason: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.drafts.length === 0 && !val.reason?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'reason is required when submitting an empty drafts array',
      })
    }
  })

const IGNORED_PATH_PATTERNS = [
  /(^|\/)(package-lock\.json|bun\.lockb?|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock|Gemfile\.lock|composer\.lock|go\.sum)$/,
  /(^|\/)(dist|build|node_modules|\.next|\.turbo|coverage)\//,
  /\.min\.(js|css)$/,
  /\.(png|jpe?g|gif|webp|ico|svg|woff2?|ttf|eot|pdf|zip|tar|gz|wasm|exe|dll|so|dylib)$/i,
  /\.generated\.[^/]+$/,
  /(^|\/)db\.types\.ts$/,
]

export function isIgnoredDiffPath(filename: string): boolean {
  return IGNORED_PATH_PATTERNS.some((re) => re.test(filename))
}

function wrapUntrusted(label: string, content: string): string {
  const redacted = scanSecrets(content).redacted
  return `<untrusted_repo_data source="${label}">\n${redacted}\n</untrusted_repo_data>`
}

export interface ToolContext {
  db: ServiceSupabase
  github: GitHubClient
  runId: string
  userId: string
  repoId: string
  fullName: string
  installationId: number
  defaultBranch: string
  isPrivate: boolean
  shaFrom: string | null
  shaTo: string
  trigger: 'tag' | 'auto' | 'manual'
  requestedPlatforms: Platform[]
  recentPosts: Array<{ platform: Platform; content: string; url: string | null }>
  questionPollMs?: number
  questionTimeoutMs?: number
  onEvent: (kind: 'status' | 'tool' | 'note', message: string) => Promise<void>
}

export interface SubmittedDraft {
  platform: Platform
  title?: string
  content: string
}

export interface ToolExecutionState {
  questionsAsked: number
  submitted?: {
    drafts: SubmittedDraft[]
    reason?: string
  }
}

export async function executeAgentTool(
  name: string,
  rawInput: unknown,
  ctx: ToolContext,
  state: ToolExecutionState,
): Promise<{ content: string; isError?: boolean }> {
  try {
    switch (name) {
      case 'get_commits': {
        await ctx.onEvent('tool', 'Reading commit history')
        const commits = await ctx.github.getCommitsInRange(
          ctx.installationId,
          ctx.fullName,
          ctx.shaFrom,
          ctx.shaTo,
          ctx.defaultBranch,
          50,
        )
        return { content: wrapUntrusted('commits', JSON.stringify(commits, null, 2)) }
      }

      case 'get_diff': {
        const parsed = GetDiffInputSchema.safeParse(rawInput ?? {})
        if (!parsed.success) {
          return { content: `Invalid input: ${parsed.error.message}`, isError: true }
        }
        await ctx.onEvent('tool', 'Inspecting repository diff')
        const base = ctx.shaFrom && !/^0+$/.test(ctx.shaFrom) ? ctx.shaFrom : ctx.defaultBranch
        const cmp = await ctx.github.getCompare(ctx.installationId, ctx.fullName, base, ctx.shaTo)
        const pathFilters = parsed.data.paths

        const chunks: string[] = []
        const truncatedFiles: string[] = []
        const skippedFiles: string[] = []
        let totalBytes = 0
        const MAX_TOTAL_BYTES = 60 * 1024

        for (const file of cmp.files) {
          if (isIgnoredDiffPath(file.filename)) {
            skippedFiles.push(file.filename)
            continue
          }
          if (pathFilters?.length && !pathFilters.some((p) => file.filename.startsWith(p))) {
            continue
          }
          if (!file.patch) {
            skippedFiles.push(`${file.filename} (no patch/binary)`)
            continue
          }

          const lines = file.patch.split('\n')
          let patchText = file.patch
          if (lines.length > 400) {
            patchText = `${lines.slice(0, 400).join('\n')}\n... [truncated ${lines.length - 400} lines]`
            truncatedFiles.push(file.filename)
          }

          const entry = `--- ${file.filename} (${file.status})\n${patchText}\n`
          const entryBytes = Buffer.byteLength(entry, 'utf8')
          if (totalBytes + entryBytes > MAX_TOTAL_BYTES) {
            truncatedFiles.push(`${file.filename} (60KB total limit reached)`)
            break
          }
          chunks.push(entry)
          totalBytes += entryBytes
        }

        const summary = [
          skippedFiles.length ? `Skipped files: ${skippedFiles.join(', ')}` : null,
          truncatedFiles.length ? `Truncated: ${truncatedFiles.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join('\n')

        const combined = `${summary ? `${summary}\n\n` : ''}${chunks.join('\n')}`
        return { content: wrapUntrusted('diff', combined || '(empty diff)') }
      }

      case 'get_file': {
        const parsed = GetFileInputSchema.safeParse(rawInput)
        if (!parsed.success) {
          return { content: `Invalid input: ${parsed.error.message}`, isError: true }
        }
        await ctx.onEvent('tool', `Reading ${parsed.data.path}`)
        const raw = await ctx.github.getFile(
          ctx.installationId,
          ctx.fullName,
          parsed.data.path,
          parsed.data.ref ?? ctx.shaTo,
        )
        const maxBytes = 40 * 1024
        const clipped =
          Buffer.byteLength(raw, 'utf8') > maxBytes
            ? `${raw.slice(0, maxBytes)}\n... [truncated at 40 KB]`
            : raw
        return { content: wrapUntrusted(`file:${parsed.data.path}`, clipped) }
      }

      case 'get_readme': {
        await ctx.onEvent('tool', 'Reading README')
        const raw = await ctx.github.getReadme(ctx.installationId, ctx.fullName, ctx.shaTo)
        const maxBytes = 20 * 1024
        const clipped =
          Buffer.byteLength(raw, 'utf8') > maxBytes
            ? `${raw.slice(0, maxBytes)}\n... [truncated at 20 KB]`
            : raw
        return { content: wrapUntrusted('readme', clipped) }
      }

      case 'get_pull_requests': {
        await ctx.onEvent('tool', 'Checking associated pull requests')
        const prs = await ctx.github.listPullRequestsForCommit(
          ctx.installationId,
          ctx.fullName,
          ctx.shaTo,
        )
        return { content: wrapUntrusted('pull_requests', JSON.stringify(prs, null, 2)) }
      }

      case 'get_recent_posts': {
        return {
          content: JSON.stringify(
            ctx.recentPosts.slice(0, 10).map((p) => ({
              platform: p.platform,
              url: p.url,
              content: p.content,
            })),
            null,
            2,
          ),
        }
      }

      case 'ask_user': {
        if (state.questionsAsked >= 3) {
          return {
            content:
              'Maximum of 3 questions per run reached. Proceed with drafting using the information you already have.',
            isError: true,
          }
        }
        const parsed = AskUserInputSchema.safeParse(rawInput)
        if (!parsed.success) {
          return { content: `Invalid input: ${parsed.error.message}`, isError: true }
        }

        state.questionsAsked += 1
        await ctx.onEvent('status', `Waiting for developer answer: ${parsed.data.question}`)

        const { data: qRow, error: qErr } = await ctx.db
          .from('agent_questions')
          .insert({
            run_id: ctx.runId,
            user_id: ctx.userId,
            question: parsed.data.question,
            options: parsed.data.options ?? null,
            allow_free_text: parsed.data.allow_free_text,
            status: 'pending',
          })
          .select('id')
          .single()

        if (qErr || !qRow) {
          throw new Error(`Failed to insert question: ${qErr?.message ?? 'unknown'}`)
        }

        await ctx.db.from('agent_runs').update({ status: 'waiting_for_user' }).eq('id', ctx.runId)

        const pollMs = ctx.questionPollMs ?? 2000
        const timeoutMs = ctx.questionTimeoutMs ?? 30 * 60 * 1000
        const deadline = Date.now() + timeoutMs
        let answerText = '(no answer)'

        while (Date.now() < deadline) {
          await sleep(pollMs)
          const { data: updated } = await ctx.db
            .from('agent_questions')
            .select('status, answer')
            .eq('id', qRow.id as string)
            .single()

          if (updated?.status === 'answered') {
            answerText = (updated.answer as string | null) ?? '(no answer)'
            break
          }
          if (updated?.status === 'skipped') {
            answerText = '(no answer)'
            break
          }
        }

        await ctx.db.from('agent_runs').update({ status: 'investigating' }).eq('id', ctx.runId)

        return { content: answerText }
      }

      case 'submit_drafts': {
        const parsed = SubmitDraftsInputSchema.safeParse(rawInput)
        if (!parsed.success) {
          return { content: `Invalid submit_drafts input: ${parsed.error.message}`, isError: true }
        }

        if (parsed.data.drafts.length === 0) {
          if (ctx.trigger !== 'auto') {
            return {
              content: 'Empty drafts array is only allowed when trigger is auto.',
              isError: true,
            }
          }
          state.submitted = { drafts: [], reason: parsed.data.reason }
          return { content: 'Accepted skip decision.' }
        }

        const validationErrors: string[] = []
        for (const d of parsed.data.drafts) {
          const ruleErrors = validateDraftRules(d, ctx.isPrivate)
          for (const err of ruleErrors) {
            validationErrors.push(`[${d.platform}] ${err}`)
          }
          const secretScan = scanSecrets(d.content)
          if (secretScan.hasSecrets) {
            validationErrors.push(
              `[${d.platform}] Draft contains potential secret(s): ${secretScan.types.join(', ')}. Remove them.`,
            )
          }
        }

        if (validationErrors.length > 0) {
          return {
            content: `Draft validation failed. Fix these issues and call submit_drafts again:\n- ${validationErrors.join('\n- ')}`,
            isError: true,
          }
        }

        state.submitted = { drafts: parsed.data.drafts }
        return { content: 'Drafts accepted.' }
      }

      default:
        return { content: `Unknown tool: ${name}`, isError: true }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    return { content: `Tool error (${name}): ${msg}`, isError: true }
  }
}
