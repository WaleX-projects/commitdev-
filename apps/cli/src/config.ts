import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { cwd, env, pid, platform } from 'node:process'
import { config as loadDotEnv } from 'dotenv'
import packageJson from '../package.json'

export const CLI_VERSION = process.env.COMMITDEV_CLI_VERSION ?? packageJson.version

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

type PublicServerConfig = Pick<CliConfig, 'serverUrl' | 'supabaseUrl' | 'supabaseAnonKey'>

let publicServerConfig: PublicServerConfig | null = null

export const DEFAULT_PUBLIC_CONFIG = {
  serverUrl: 'https://server-silent-sun-1695.fly.dev',
} as const

export class ConfigFileError extends Error {
  constructor(path: string) {
    super(
      `Invalid config file at ${path}. Run \`cdv config repair\` to back it up and recreate it.`,
    )
    this.name = 'ConfigFileError'
  }
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function loadSharedWorkspaceEnv(): void {
  let dir = cwd()
  while (true) {
    if (
      existsSync(join(dir, 'apps', 'cli', 'package.json')) &&
      existsSync(join(dir, 'packages', 'shared', 'package.json'))
    ) {
      loadDotEnv({ path: join(dir, '.env'), quiet: true })
      return
    }

    const parent = dirname(dir)
    if (parent === dir) return
    dir = parent
  }
}

loadSharedWorkspaceEnv()

export function getConfigDir(): string {
  if (platform === 'win32' && env.APPDATA) {
    return join(env.APPDATA, 'commitdev')
  }
  return join(homedir(), '.config', 'commitdev')
}

export function getConfigFilePath(): string {
  return join(getConfigDir(), 'config.json')
}

export function clearConfigDirectory(configDir = getConfigDir()): boolean {
  if (!existsSync(configDir)) return false
  rmSync(configDir, { recursive: true })
  return true
}

function ensureConfigDir(): string {
  const dir = getConfigDir()
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
  return dir
}

export function parseConfigFileContents(
  contents: string,
  configPath = getConfigFilePath(),
): Partial<CliConfig> {
  let parsed: unknown
  try {
    parsed = JSON.parse(contents)
  } catch {
    throw new ConfigFileError(configPath)
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ConfigFileError(configPath)
  }

  const record = parsed as Record<string, unknown>
  for (const key of ['serverUrl', 'supabaseUrl', 'supabaseAnonKey', 'defaultRepoId'] as const) {
    const value = record[key]
    if (value !== undefined && typeof value !== 'string') {
      throw new ConfigFileError(configPath)
    }
  }

  for (const key of ['serverUrl', 'supabaseUrl'] as const) {
    const value = record[key]
    if (typeof value === 'string' && value.trim() && !isHttpUrl(value.trim())) {
      throw new ConfigFileError(configPath)
    }
  }

  return record as Partial<CliConfig>
}

function readFileConfig(): Partial<CliConfig> {
  const configPath = getConfigFilePath()
  if (!existsSync(configPath)) return {}
  return parseConfigFileContents(readFileSync(configPath, 'utf8'), configPath)
}

export function loadConfigForSetup(): CliConfig {
  const fileCfg = readFileConfig()
  const remoteConfig = publicServerConfig

  const serverUrl =
    env.SERVER_PUBLIC_URL?.trim() ||
    remoteConfig?.serverUrl ||
    fileCfg.serverUrl?.trim() ||
    DEFAULT_PUBLIC_CONFIG.serverUrl

  const supabaseUrl =
    env.SUPABASE_URL?.trim() || remoteConfig?.supabaseUrl || fileCfg.supabaseUrl?.trim() || ''

  const supabaseAnonKey =
    env.SUPABASE_ANON_KEY?.trim() ||
    remoteConfig?.supabaseAnonKey ||
    fileCfg.supabaseAnonKey?.trim() ||
    ''

  return {
    serverUrl,
    supabaseUrl,
    supabaseAnonKey,
    defaultRepoId: fileCfg.defaultRepoId,
  }
}

export function loadConfig(): CliConfig {
  const config = loadConfigForSetup()
  if (
    !isHttpUrl(config.serverUrl) ||
    !isHttpUrl(config.supabaseUrl) ||
    !config.supabaseAnonKey.trim()
  ) {
    throw new Error(
      'CLI is not configured with Supabase credentials. Run `cdv config init` to set it up.',
    )
  }
  return config
}

export async function fetchPublicServerConfig(
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<PublicServerConfig> {
  const bootstrapConfig = loadConfigForSetup()
  const url = `${bootstrapConfig.serverUrl.replace(/\/$/, '')}/get-config`

  let response: Response
  try {
    response = await fetchImpl(url, { signal: AbortSignal.timeout(5_000) })
  } catch (error) {
    const detail = error instanceof Error ? `: ${error.message}` : ''
    throw new Error(`Could not fetch current CommitDev configuration from ${url}${detail}`)
  }

  if (!response.ok) {
    throw new Error(
      `Could not fetch current CommitDev configuration from ${url} (HTTP ${response.status})`,
    )
  }

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new Error(`The configuration endpoint at ${url} returned invalid JSON`)
  }

  if (!payload || typeof payload !== 'object' || !('config' in payload)) {
    throw new Error(`The configuration endpoint at ${url} returned an invalid response`)
  }

  const config = payload.config
  if (
    !config ||
    typeof config !== 'object' ||
    !('serverUrl' in config) ||
    !('supabaseUrl' in config) ||
    !('supabaseAnonKey' in config) ||
    typeof config.serverUrl !== 'string' ||
    typeof config.supabaseUrl !== 'string' ||
    typeof config.supabaseAnonKey !== 'string' ||
    !isHttpUrl(config.serverUrl) ||
    !isHttpUrl(config.supabaseUrl) ||
    !config.supabaseAnonKey.trim()
  ) {
    throw new Error(`The configuration endpoint at ${url} returned invalid public settings`)
  }

  return {
    serverUrl: config.serverUrl,
    supabaseUrl: config.supabaseUrl,
    supabaseAnonKey: config.supabaseAnonKey,
  }
}

export async function refreshPublicServerConfig(): Promise<PublicServerConfig> {
  publicServerConfig = await fetchPublicServerConfig()
  return publicServerConfig
}

export function saveConfig(cfg: Partial<CliConfig>): void {
  const dir = ensureConfigDir()
  const current = loadConfigForSetup()
  const next = { ...current, ...cfg }
  const path = getConfigFilePath()
  const tempPath = `${path}.${pid}.tmp`
  writeFileSync(
    tempPath,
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
    { encoding: 'utf8', mode: 0o600 },
  )
  renameSync(tempPath, path)
  if (platform !== 'win32') {
    chmodSync(path, 0o600)
    chmodSync(dir, 0o700)
  }
}

export function moveCorruptConfigFileToBackup(configPath = getConfigFilePath()): string {
  if (!existsSync(configPath)) {
    throw new Error(`No config file found at ${configPath}.`)
  }

  try {
    parseConfigFileContents(readFileSync(configPath, 'utf8'), configPath)
  } catch (error) {
    if (!(error instanceof ConfigFileError)) throw error
    const timestamp = new Date().toISOString().replaceAll(':', '-')
    let backupPath = `${configPath}.corrupt-${timestamp}`
    let suffix = 1
    while (existsSync(backupPath)) {
      backupPath = `${configPath}.corrupt-${timestamp}-${suffix}`
      suffix++
    }
    renameSync(configPath, backupPath)
    return backupPath
  }

  throw new Error(`Config file at ${configPath} is valid; it was not changed.`)
}

export function loadSession(): CliSession | null {
  const sessionPath = join(getConfigDir(), 'session.json')
  if (!existsSync(sessionPath)) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(sessionPath, 'utf8'))
  } catch {
    throw new Error(
      `Invalid session file at ${sessionPath}. Run \`cdv logout\`, then \`cdv login\`.`,
    )
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed) ||
    typeof (parsed as Record<string, unknown>).refresh_token !== 'string'
  ) {
    throw new Error(
      `Invalid session file at ${sessionPath}. Run \`cdv logout\`, then \`cdv login\`.`,
    )
  }

  return parsed as CliSession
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
