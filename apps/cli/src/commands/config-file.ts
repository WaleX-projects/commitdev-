import { existsSync } from 'node:fs'
import { env } from 'node:process'
import * as p from '@clack/prompts'
import { CliError } from '../client.ts'
import {
  type CliConfig,
  ConfigFileError,
  DEFAULT_PUBLIC_CONFIG,
  EXIT_USER_ERROR,
  getConfigFilePath,
  isHttpUrl,
  loadConfigForSetup,
  moveCorruptConfigFileToBackup,
  saveConfig,
} from '../config.ts'
import { theme } from '../theme.ts'
import { ensureTty } from '../utils.ts'

function isConfigured(config: CliConfig): boolean {
  return (
    isHttpUrl(config.serverUrl) &&
    isHttpUrl(config.supabaseUrl) &&
    config.supabaseUrl !== DEFAULT_PUBLIC_CONFIG.supabaseUrl &&
    config.supabaseAnonKey.length > 0 &&
    config.supabaseAnonKey !== DEFAULT_PUBLIC_CONFIG.supabaseAnonKey
  )
}

async function collectConfig(current: CliConfig): Promise<CliConfig | null> {
  let serverUrl = env.SERVER_PUBLIC_URL?.trim() || current.serverUrl
  let supabaseUrl = env.SUPABASE_URL?.trim() || current.supabaseUrl
  let supabaseAnonKey = env.SUPABASE_ANON_KEY?.trim() || current.supabaseAnonKey

  const needsServerUrl = !isHttpUrl(serverUrl)
  const needsSupabaseUrl =
    !isHttpUrl(supabaseUrl) || supabaseUrl === DEFAULT_PUBLIC_CONFIG.supabaseUrl
  const needsAnonKey = !supabaseAnonKey || supabaseAnonKey === DEFAULT_PUBLIC_CONFIG.supabaseAnonKey

  if (needsServerUrl || needsSupabaseUrl || needsAnonKey) {
    ensureTty(
      'Set the missing configuration values in the environment or run this command in a terminal.',
    )
    p.intro(`${theme.accent('cdv')} config setup`)

    if (needsServerUrl) {
      const answer = await p.text({
        message: 'CommitDev server URL',
        initialValue: DEFAULT_PUBLIC_CONFIG.serverUrl,
        validate: (value) =>
          value && isHttpUrl(value.trim()) ? undefined : 'Enter a valid http(s) URL.',
      })
      if (p.isCancel(answer) || typeof answer !== 'string') {
        p.cancel('Cancelled.')
        return null
      }
      serverUrl = answer.trim()
    }

    if (needsSupabaseUrl) {
      const answer = await p.text({
        message: 'Supabase project URL',
        placeholder: 'https://your-project.supabase.co',
        validate: (value) =>
          value && isHttpUrl(value.trim()) ? undefined : 'Enter a valid http(s) URL.',
      })
      if (p.isCancel(answer) || typeof answer !== 'string') {
        p.cancel('Cancelled.')
        return null
      }
      supabaseUrl = answer.trim()
    }

    if (needsAnonKey) {
      const answer = await p.password({
        message: 'Supabase anon/public key',
        validate: (value) => (value?.trim() ? undefined : 'The public anon key is required.'),
      })
      if (p.isCancel(answer) || typeof answer !== 'string') {
        p.cancel('Cancelled.')
        return null
      }
      supabaseAnonKey = answer.trim()
    }
  }

  return { ...current, serverUrl, supabaseUrl, supabaseAnonKey }
}

export async function cmdConfigFile(action?: string): Promise<void> {
  if (action !== 'init' && action !== 'repair') {
    throw new CliError('Usage: cdv config init|repair', EXIT_USER_ERROR)
  }

  const path = getConfigFilePath()
  let backupPath: string | null = null
  let current: CliConfig

  try {
    current = loadConfigForSetup()
  } catch (error) {
    if (action !== 'repair' || !(error instanceof ConfigFileError)) throw error
    backupPath = moveCorruptConfigFileToBackup()
    current = loadConfigForSetup()
  }

  const fileExists = backupPath === null && existsSync(path)
  if (fileExists && isConfigured(current)) {
    console.log(`${theme.success('Config is valid.')} ${path}`)
    return
  }

  const config = await collectConfig(current)
  if (!config) return

  saveConfig(config)
  if (backupPath) {
    console.log(`Previous malformed config preserved at ${backupPath}`)
  }
  console.log(`${theme.success('Config saved.')} ${path}`)
}
