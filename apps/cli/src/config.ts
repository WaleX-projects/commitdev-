import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { env, platform } from 'node:process'

export const CLI_VERSION = '0.1.0'

export const EXIT_SUCCESS = 0
export const EXIT_USER_ERROR = 1
export const EXIT_AUTH_REQUIRED = 2
export const EXIT_NETWORK_ERROR = 3

export interface CliConfig {
  serverUrl: string
  supabaseUrl: string
  supabaseAnonKey: string
  defaultRepoId?: string
}

export interface CliSession {
  refresh_token: string
  access_token?: string
  expires_at?: number
  user_id?: string
}

const SERVER_URL = env.SERVER_PUBLIC_URL ?? 'http://127.0.0.1:8787'

export function getConfigDir(): string {
  if (platform === 'win32' && env.APPDATA) {
    return join(env.APPDATA, 'commitdev')
  }
  return join(homedir(), '.config', 'commitdev')
}

function ensureConfigDir(): string {
  const dir = getConfigDir()
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  return dir
}

export function loadConfig(): CliConfig {
  const path = join(getConfigDir(), 'config.json')
  let fileCfg: Partial<CliConfig> = {}
  if (existsSync(path)) {
    try {
      fileCfg = JSON.parse(readFileSync(path, 'utf8')) as Partial<CliConfig>
    } catch {
      fileCfg = {}
    }
  }

  const supabaseUrl = env.SUPABASE_URL
  const supabaseAnonKey = env.SUPABASE_ANON_KEY
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Set SUPABASE_URL and SUPABASE_ANON_KEY in the repository-root .env file.')
  }

  return {
    serverUrl: env.SERVER_PUBLIC_URL ?? fileCfg.serverUrl ?? SERVER_URL,
    supabaseUrl,
    supabaseAnonKey,
    defaultRepoId: fileCfg.defaultRepoId,
  }
}

export function saveConfig(cfg: Partial<CliConfig>): void {
  const dir = ensureConfigDir()
  const current = loadConfig()
  const next = { ...current, ...cfg }
  writeFileSync(
    join(dir, 'config.json'),
    JSON.stringify({ serverUrl: next.serverUrl, defaultRepoId: next.defaultRepoId }, null, 2),
    'utf8',
  )
}

export function loadSession(): CliSession | null {
  const path = join(getConfigDir(), 'session.json')
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as CliSession
  } catch {
    return null
  }
}

export function saveSession(session: CliSession): void {
  const dir = ensureConfigDir()
  const path = join(dir, 'session.json')
  writeFileSync(path, JSON.stringify(session, null, 2), { encoding: 'utf8', mode: 0o600 })
  if (platform !== 'win32') {
    chmodSync(path, 0o600)
  }
}

export function clearSession(): void {
  const path = join(getConfigDir(), 'session.json')
  if (existsSync(path)) {
    writeFileSync(path, '', { encoding: 'utf8', mode: 0o600 })
    const { unlinkSync } = require('node:fs') as typeof import('node:fs')
    unlinkSync(path)
  }
}
