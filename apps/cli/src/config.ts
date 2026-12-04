import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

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

const DEFAULT_SERVER_URL = process.env.CDV_DEFAULT_SERVER_URL ?? 'http://127.0.0.1:8787'
const DEFAULT_SUPABASE_URL = process.env.CDV_DEFAULT_SUPABASE_URL ?? 'http://127.0.0.1:54321'
const DEFAULT_SUPABASE_ANON_KEY = process.env.CDV_DEFAULT_SUPABASE_ANON_KEY ?? ''

export function getConfigDir(): string {
  if (process.platform === 'win32' && process.env.APPDATA) {
    return join(process.env.APPDATA, 'commitdev')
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

  return {
    serverUrl: process.env.CDV_SERVER_URL ?? fileCfg.serverUrl ?? DEFAULT_SERVER_URL,
    supabaseUrl: process.env.CDV_SUPABASE_URL ?? fileCfg.supabaseUrl ?? DEFAULT_SUPABASE_URL,
    supabaseAnonKey:
      process.env.CDV_SUPABASE_ANON_KEY ?? fileCfg.supabaseAnonKey ?? DEFAULT_SUPABASE_ANON_KEY,
    defaultRepoId: fileCfg.defaultRepoId,
  }
}

export function saveConfig(cfg: Partial<CliConfig>): void {
  const dir = ensureConfigDir()
  const current = loadConfig()
  const next = { ...current, ...cfg }
  writeFileSync(join(dir, 'config.json'), JSON.stringify(next, null, 2), 'utf8')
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
  if (process.platform !== 'win32') {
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
