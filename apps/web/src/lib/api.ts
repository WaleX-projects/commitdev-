import type { ApiError, Platform } from '@commitdev/shared'
import { supabase } from './supabase.ts'

const SERVER_URL = (import.meta.env.VITE_SERVER_URL || 'http://127.0.0.1:8787').replace(/\/$/, '')

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'ApiClientError'
  }
}

function readApiError(value: unknown): ApiError | null {
  if (!value || typeof value !== 'object' || !('error' in value)) return null
  const error = value.error
  if (
    !error ||
    typeof error !== 'object' ||
    !('code' in error) ||
    !('message' in error) ||
    typeof error.code !== 'string' ||
    typeof error.message !== 'string'
  ) {
    return null
  }
  return { error: { code: error.code, message: error.message } }
}

async function request<T>(
  path: string,
  opts: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (opts.auth !== false) {
    let sessionResult: Awaited<ReturnType<typeof supabase.auth.getSession>>
    try {
      sessionResult = await supabase.auth.getSession()
    } catch {
      throw new ApiClientError('AUTH_UNAVAILABLE', 'Could not check your sign-in status.', 0)
    }
    if (sessionResult.error) {
      throw new ApiClientError(
        'AUTH_UNAVAILABLE',
        `Could not check your sign-in status: ${sessionResult.error.message}`,
        0,
      )
    }
    const { data } = sessionResult
    const token = data.session?.access_token
    if (!token) {
      throw new ApiClientError('UNAUTHORIZED', 'Not signed in', 401)
    }
    headers.Authorization = `Bearer ${token}`
  }

  let res: Response
  try {
    res = await fetch(`${SERVER_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(15_000),
    })
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === 'TimeoutError'
    throw new ApiClientError(
      timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
      timedOut
        ? 'The request timed out. Please try again.'
        : 'Could not reach the server. Check your connection and try again.',
      0,
    )
  }

  let payload: unknown = null
  try {
    const text = await res.text()
    if (text.trim()) payload = JSON.parse(text)
  } catch {
    if (res.ok) {
      throw new ApiClientError('INVALID_RESPONSE', 'The server returned invalid JSON.', res.status)
    }
  }

  if (!res.ok) {
    const errBody = readApiError(payload)
    throw new ApiClientError(
      errBody?.error?.code ?? 'SERVER_ERROR',
      errBody?.error?.message ?? `Request failed (${res.status})`,
      res.status,
    )
  }

  if (payload === null) {
    throw new ApiClientError(
      'EMPTY_RESPONSE',
      'The server returned an empty response. Please try again.',
      res.status,
    )
  }

  return payload as T
}

export interface GitHubRepoItem {
  github_repo_id: number
  full_name: string
  default_branch: string
  is_private: boolean
  installation_id: number
}

export interface TriggerRunResponse {
  run: { id: string; status: string }
  skipped?: boolean
  reason?: string
}

export interface DraftRecord {
  id: string
  run_id: string
  user_id: string
  repo_id: string
  platform: Platform
  title: string | null
  original_content: string
  final_content: string
  is_suggestion: boolean
  status: 'draft' | 'approved' | 'rejected' | 'publishing' | 'published' | 'failed'
  parent_draft_id: string | null
  scheduled_at: string | null
  error: string | null
  created_at: string
  updated_at: string
}

export const api = {
  approveDeviceCode: (user_code: string, refresh_token: string) =>
    request<{ ok: true }>('/auth/device/approve', {
      method: 'POST',
      body: { user_code, refresh_token },
    }),

  listGitHubRepos: () => request<{ repos: GitHubRepoItem[] }>('/github/repos'),

  linkRepo: (input: { github_repo_id?: number; full_name?: string }) =>
    request<{ repo: Record<string, unknown> }>('/repos/link', {
      method: 'POST',
      body: input,
    }),

  triggerRun: (input: {
    repo_id: string
    sha_from?: string
    sha_to?: string
    branch?: string
    platforms?: Platform[]
  }) =>
    request<TriggerRunResponse>('/runs/trigger', {
      method: 'POST',
      body: { ...input, trigger: 'manual' },
    }),

  approveDraft: (id: string) =>
    request<{ draft: DraftRecord }>(`/drafts/${id}/approve`, { method: 'POST' }),

  regenerateDraft: (id: string, note?: string) =>
    request<{ draft: DraftRecord }>(`/drafts/${id}/regenerate`, {
      method: 'POST',
      body: { note: note?.trim() || undefined },
    }),

  composeDraft: (input: {
    platform: Platform
    text: string
    title?: string
    repo_id?: string
    polish?: boolean
  }) =>
    request<{ draft: DraftRecord }>('/drafts/compose', {
      method: 'POST',
      body: input,
    }),

  createMediaUploadUrl: (input: {
    mime_type: string
    bytes: number
    draft_id?: string
    run_id?: string
    source?: 'user' | 'screenshot' | 'generated'
  }) =>
    request<{ media_id: string; storage_path: string; upload_url: string }>('/media/upload-url', {
      method: 'POST',
      body: input,
    }),

  startOAuth: (platform: 'linkedin' | 'x' | 'bluesky', handle?: string) =>
    request<{ url: string }>(
      `/integrations/${platform}/start${handle ? `?handle=${encodeURIComponent(handle)}` : ''}`,
    ),

  disconnectBluesky: () =>
    request<{ ok: boolean }>('/integrations/bluesky', {
      method: 'DELETE',
    }),

  saveIntegrationKey: (platform: 'devto' | 'hashnode', api_key: string) =>
    request<{ integration: Record<string, unknown> }>(`/integrations/${platform}/key`, {
      method: 'PUT',
      body: { api_key },
    }),

  getCliLatest: () =>
    request<{
      version: string
      downloads: Record<string, string>
      checksums_url?: string
    }>('/cli/latest', { auth: false }),
}
