import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import {
  clearSession,
  EXIT_AUTH_REQUIRED,
  EXIT_NETWORK_ERROR,
  loadConfig,
  loadSession,
  saveSession,
} from './config.ts'

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode: number,
  ) {
    super(message)
  }
}

export function createCliSupabase(accessToken?: string): SupabaseClient {
  const cfg = loadConfig()

  return createClient(cfg.supabaseUrl,
     cfg.supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    ...(accessToken
      ? {
          global: {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        }
      : {}),
  })
}

export async function getAuthenticatedContext(): Promise<{
  supabase: SupabaseClient
  accessToken: string
  userId: string
}> {
  const session = loadSession()
  if (!session?.refresh_token) {
    throw new CliError('Not logged in. Run `cdv login` first.', EXIT_AUTH_REQUIRED)
  }

  if (
    session.access_token &&
    session.expires_at &&
    session.expires_at > Date.now() + 30_000 &&
    session.user_id
  ) {
    return {
      supabase: createCliSupabase(session.access_token),
      accessToken: session.access_token,
      userId: session.user_id,
    }
  }

  const anon = createCliSupabase()
  let data: Awaited<ReturnType<typeof anon.auth.refreshSession>>['data']
  let error: Awaited<ReturnType<typeof anon.auth.refreshSession>>['error']
  try {
    const res = await anon.auth.refreshSession({ refresh_token: session.refresh_token })
    data = res.data
    error = res.error
  } catch {
    throw new CliError(
      "Can't reach CommitDev. Check your connection and try again.",
      EXIT_NETWORK_ERROR,
    )
  }

  if (error || !data.session || !data.user) {
    clearSession()
    throw new CliError('Session expired. Run `cdv login` to sign in again.', EXIT_AUTH_REQUIRED)
  }

  saveSession({
    refresh_token: data.session.refresh_token,
    access_token: data.session.access_token,
    expires_at: data.session.expires_at ? data.session.expires_at * 1000 : Date.now() + 3600_000,
    user_id: data.user.id,
  })

  return {
    supabase: createCliSupabase(data.session.access_token),
    accessToken: data.session.access_token,
    userId: data.user.id,
  }
}

export async function serverRequest<T>(
  path: string,
  opts: {
    method?: string
    body?: unknown
    accessToken?: string
    timeoutMs?: number
  } = {},
): Promise<T> {
  const cfg = loadConfig()
  const url = `${cfg.serverUrl.replace(/\/$/, '')}${path}`
  const headers: Record<string, string> = {}
  if (opts.accessToken) {
    headers.Authorization = `Bearer ${opts.accessToken}`
  }
  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  let res: Response
  try {
    res = await fetch(url, {
      method: opts.method ?? 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
    })
  } catch {
    throw new CliError(
      "Can't reach CommitDev. Check your connection and try again.",
      EXIT_NETWORK_ERROR,
    )
  }

  const json = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string }
  } | null

  if (!res.ok) {
    const msg = json?.error?.message ?? `Server error (${res.status})`
    throw new CliError(msg, res.status === 401 ? EXIT_AUTH_REQUIRED : 1)
  }

  return json as T
}
