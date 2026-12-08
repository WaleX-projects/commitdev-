import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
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

const DEFAULT_PUBLIC_CONFIG = {
  serverUrl: 'http://127.0.0.1:8787',
  supabaseUrl: 'https://your-project-ref.supabase.co',
  supabaseAnonKey: 'your-public-supabase-anon-key',
} as const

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

function readFileConfig(): Partial<CliConfig> {
  const configPath = join(getConfigDir(), 'config.json')
  if (!existsSync(configPath)) return {}
  try {
    return JSON.parse(readFileSync(configPath, 'utf8')) as Partial<CliConfig>
  } catch {
    return {}
  }
}

export function loadConfig(): CliConfig {
  const fileCfg = readFileConfig()

  const serverUrl =
    env.SERVER_PUBLIC_URL?.trim() ||
    fileCfg.serverUrl?.trim() ||
    DEFAULT_PUBLIC_CONFIG.serverUrl

  const supabaseUrl =
    env.SUPABASE_URL?.trim() ||
    fileCfg.supabaseUrl?.trim() ||
    DEFAULT_PUBLIC_CONFIG.supabaseUrl

  const supabaseAnonKey =
    env.SUPABASE_ANON_KEY?.trim() ||
    fileCfg.supabaseAnonKey?.trim() ||
    DEFAULT_PUBLIC_CONFIG.supabaseAnonKey

  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error('Missing Supabase client configuration.')
  }

  return {
    serverUrl,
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
    JSON.stringify(
      {
        serverUrl: next.serverUrl,
        supabaseUrl: next.supabaseUrl,
        supabaseAnonKey: next.supabaseAnonKey,
        defaultRepoId: next.defaultRepoId,
      },
      null,
      2,
    ),
    'utf8',
  )
}

export function loadSession(): CliSession | null {
  const sessionPath = join(getConfigDir(), 'session.json')
  if (!existsSync(sessionPath)) return null
  try {
    return JSON.parse(readFileSync(sessionPath, 'utf8')) as CliSession
  } catch {
    return null
  }
}

export function saveSession(session: CliSession): void {
  const dir = ensureConfigDir()
  const sessionPath = join(dir, 'session.json')
  writeFileSync(sessionPath, JSON.stringify(session, null, 2), { encoding: 'utf8', mode: 0o600 })
  if (platform !== 'win32') {
    chmodSync(sessionPath, 0o600)
  }
}

export function clearSession(): void {
  const sessionPath = join(getConfigDir(), 'session.json')
  if (existsSync(sessionPath)) {
    writeFileSync(sessionPath, '', { encoding: 'utf8', mode: 0o600 })
    unlinkSync(sessionPath)
  }
}