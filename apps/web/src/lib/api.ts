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

async function request<T>(
  path: string,
  opts: { method?: string; body?: unknown; auth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (opts.auth !== false) {
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) {
      throw new ApiClientError('UNAUTHORIZED', 'Not signed in', 401)
    }
    headers.Authorization = `Bearer ${token}`
  }

  const res = await fetch(`${SERVER_URL}${path}`, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })

  const json = (await res.json().catch(() => null)) as T | ApiError | null
  if (!res.ok) {
    const errBody = json as ApiError | null
    throw new ApiClientError(
      errBody?.error?.code ?? 'SERVER_ERROR',
      errBody?.error?.message ?? `Request failed (${res.status})`,
      res.status,
    )
  }

  return json as T
}

export interface GitHubRepoItem {
  github_repo_id: number
  full_name: string
  default_branch: string
  is_private: boolean
  installation_id: number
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
    request<{ run: { id: string; status: string } }>('/runs/trigger', {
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

  startOAuth: (platform: 'linkedin' | 'x') =>
    request<{ url: string }>(`/integrations/${platform}/start`),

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
