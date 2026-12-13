#!/usr/bin/env bun
import { parse } from '@bomb.sh/args'
import { CliError } from './client.ts'
import { cmdLogin, cmdLogout, cmdWhoami } from './commands/auth.ts'
import { cmdConfigFile } from './commands/config-file.ts'
import { cmdAuto, cmdConfig, cmdConnect, cmdDisconnect, cmdPause } from './commands/control.ts'
import {
  cmdAnswer,
  cmdApprove,
  cmdDrafts,
  cmdEdit,
  cmdPosts,
  cmdRedo,
  cmdSkip,
} from './commands/drafts.ts'
import { cmdHookPush } from './commands/hook.ts'
import { cmdInbox, cmdPost } from './commands/inbox.ts'
import { cmdInit, cmdUninstall } from './commands/init.ts'
import { cmdSnap } from './commands/snap.ts'
import { cmdDoctor, cmdStatus, cmdSync, cmdUpdate } from './commands/status.ts'
import { CLI_VERSION, EXIT_USER_ERROR, refreshPublicServerConfig } from './config.ts'
import { setNoColor, theme } from './theme.ts'

function printMainHelp(): void {
  console.log(`${theme.accent('cdv')} v${CLI_VERSION} — Turn coding activity into developer posts

${theme.primary('Usage:')}
  cdv [command] [options]

${theme.primary('Daily:')}
  cdv                           Open the interactive inbox
  cdv snap [file]               Attach screenshot/image to latest draft
  cdv post                      Draft a post for the last pushed range

${theme.primary('Setup:')}
  cdv init                      Link current repo and install git hook
  cdv login                     Sign in via browser device flow
  cdv logout                    Clear local session
  cdv whoami                    Show account, repo, and platforms
  cdv uninstall [--purge]       Remove git hook and local config (optionally server data)

${theme.primary('Drafts & Posts:')}
  cdv drafts [--all]            List drafts
  cdv approve [id]              Approve and publish a draft
  cdv edit [id]                 Edit a draft in $EDITOR
  cdv redo [id] [--note "..."]  Regenerate a draft
  cdv skip [id]                 Reject a draft
  cdv answer [id]               Answer a pending agent question
  cdv posts [--limit N]         List published posts

${theme.primary('Control & Diagnostics:')}
  cdv auto on|off               Toggle auto mode for current repo
  cdv pause | resume            Pause/resume CommitDev for current repo
  cdv connect <platform>        Connect linkedin, x, devto, hashnode, or bluesky
  cdv disconnect <platform>     Disconnect a platform
  cdv config init|repair       Create or repair local config.json
  cdv config [get|set]         View or update account preferences
  cdv status                    Show runs, counts, and connection state
  cdv doctor [--fix]            Diagnose and repair setup issues
  cdv sync                      Refresh repo metadata from GitHub
  cdv update                    Update cdv binary to latest release

${theme.primary('Global flags:')}
  --help, -h                    Show help
  --version, -v                 Show version
  --json                        Machine-readable JSON output
  --no-color                    Disable ANSI colors`)
}

const COMMAND_HELP: Record<string, string> = {
  post: 'Usage: cdv post [--platform x,linkedin] [--range <from>..<to>]\nExample: cdv post --platform x,linkedin',
  snap: 'Usage: cdv snap [file] [--draft <id>]\nExample: cdv snap ./screenshot.png',
  init: 'Usage: cdv init\nLinks the current GitHub repository and installs the pre-push hook.',
  drafts: 'Usage: cdv drafts [--all] [--json]',
  approve: 'Usage: cdv approve [id]',
  edit: 'Usage: cdv edit [id]',
  redo: 'Usage: cdv redo [id] [--note "..."]',
  skip: 'Usage: cdv skip [id]',
  answer: 'Usage: cdv answer [id]',
  posts: 'Usage: cdv posts [--limit N] [--json]',
  auto: 'Usage: cdv auto on|off',
  connect: 'Usage: cdv connect <linkedin|x|devto|hashnode|bluesky>',
  disconnect: 'Usage: cdv disconnect <linkedin|x|devto|hashnode|bluesky>',
  config:
    'Usage: cdv config init|repair | cdv config [get|set] [default_platforms|auto_publish|mode] [value]',
  doctor: 'Usage: cdv doctor [--fix] [--json]',
  uninstall:
    'Usage: cdv uninstall [--purge]\nRemoves the local config directory; --purge also deletes current repo data.',
}

async function main(): Promise<void> {
  const args = parse(process.argv.slice(2), {
    boolean: ['help', 'version', 'json', 'no-color', 'all', 'fix', 'purge'],
    string: ['platform', 'range', 'draft', 'note', 'limit', 'local-sha', 'remote-sha', 'ref'],
    alias: { h: 'help', v: 'version' },
  })

  if (args['no-color']) {
    setNoColor(true)
  }

  if (args.version) {
    console.log(CLI_VERSION)
    return
  }

  const cmd = args._[0] ? String(args._[0]) : undefined
  const arg1 = args._[1] ? String(args._[1]) : undefined
  const arg2 = args._[2] ? String(args._[2]) : undefined
  const arg3 = args._[3] ? String(args._[3]) : undefined

  if (args.help) {
    if (cmd && COMMAND_HELP[cmd]) {
      console.log(COMMAND_HELP[cmd])
    } else {
      printMainHelp()
    }
    return
  }

  const localOnlyCommand =
    cmd === 'logout' ||
    cmd === 'uninstall' ||
    (cmd === 'config' && (arg1 === 'init' || arg1 === 'repair'))
  if (!localOnlyCommand) {
    await refreshPublicServerConfig()
  }

  switch (cmd) {
    case undefined:
      await cmdInbox()
      return
    case 'login':
      await cmdLogin()
      return
    case 'logout':
      await cmdLogout()
      return
    case 'whoami':
      await cmdWhoami(Boolean(args.json))
      return
    case 'init':
      await cmdInit()
      return
    case 'uninstall':
      await cmdUninstall(Boolean(args.purge))
      return
    case 'snap':
      await cmdSnap(arg1, args.draft)
      return
    case 'post':
      await cmdPost({ platform: args.platform, range: args.range })
      return
    case 'drafts':
      await cmdDrafts(Boolean(args.all), Boolean(args.json))
      return
    case 'approve':
      await cmdApprove(arg1)
      return
    case 'edit':
      await cmdEdit(arg1)
      return
    case 'redo':
      await cmdRedo(arg1, args.note)
      return
    case 'skip':
      await cmdSkip(arg1)
      return
    case 'answer':
      await cmdAnswer(arg1)
      return
    case 'posts':
      await cmdPosts(args.limit ? Number(args.limit) : 20, Boolean(args.json))
      return
    case 'auto':
      await cmdAuto(arg1)
      return
    case 'pause':
      await cmdPause(true)
      return
    case 'resume':
      await cmdPause(false)
      return
    case 'connect':
      await cmdConnect(arg1)
      return
    case 'disconnect':
      await cmdDisconnect(arg1)
      return
    case 'config':
      if (arg1 === 'init' || arg1 === 'repair') {
        await cmdConfigFile(arg1)
        return
      }
      await cmdConfig(arg1, arg2, arg3)
      return
    case 'status':
      await cmdStatus(Boolean(args.json))
      return
    case 'doctor':
      await cmdDoctor(Boolean(args.fix), Boolean(args.json))
      return
    case 'sync':
      await cmdSync()
      return
    case 'update':
      await cmdUpdate()
      return
    case 'hook':
      if (arg1 === 'push') {
        await cmdHookPush({
          localSha: args['local-sha'],
          remoteSha: args['remote-sha'],
          ref: args.ref,
        })
      }
      return
    default:
      throw new CliError(`Unknown command '${cmd}'. Run \`cdv --help\`.`, EXIT_USER_ERROR)
  }
}

main().catch((err) => {
  if (err instanceof CliError) {
    console.error(`${theme.error('Error:')} ${err.message}`)
    process.exit(err.exitCode)
  }
  console.error(`${theme.error('Error:')} ${err instanceof Error ? err.message : String(err)}`)
  process.exit(EXIT_USER_ERROR)
})
