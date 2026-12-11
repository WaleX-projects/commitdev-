import { CliError } from '../client.ts'
import {
  type CliConfig,
  ConfigFileError,
  EXIT_USER_ERROR,
  getConfigFilePath,
  loadConfigForSetup,
  moveCorruptConfigFileToBackup,
  refreshPublicServerConfig,
  saveConfig,
} from '../config.ts'
import { theme } from '../theme.ts'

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
    if (!(error instanceof ConfigFileError)) throw error
    backupPath = moveCorruptConfigFileToBackup()
    current = loadConfigForSetup()
  }

  if (backupPath) {
    console.log(`Previous malformed config preserved at ${backupPath}`)
  }

  const publicConfig = await refreshPublicServerConfig()
  saveConfig({ ...current, ...publicConfig })
  console.log(`${theme.success('Config saved.')} ${path}`)
}
