import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as p from '@clack/prompts'
import { CliError } from './client.ts'
import { EXIT_USER_ERROR } from './config.ts'
import { getGitRoot, getOriginRemote, parseGitHubRemote } from './git.ts'

export function ensureTty(message = 'This command requires an interactive terminal.'): void {
  if (!process.stdin.isTTY) {
    throw new CliError(message, EXIT_USER_ERROR)
  }
}

export function openBrowser(url: string): void {
  const cmd =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['cmd', '/c', 'start', '', url]
        : ['xdg-open', url]
  try {
    Bun.spawn(cmd, { stdout: 'ignore', stderr: 'ignore', stdin: 'ignore' })
  } catch {
    // Best-effort
  }
}

export function resolveUniquePrefix<T extends { id: string }>(
  items: T[],
  prefix: string,
  label = 'item',
): T {
  const clean = prefix.trim().toLowerCase()
  if (clean.length < 6) {
    throw new CliError(`ID prefix '${prefix}' must be at least 6 characters.`, EXIT_USER_ERROR)
  }
  const matches = items.filter((i) => i.id.toLowerCase().startsWith(clean))
  if (matches.length === 0) {
    throw new CliError(`No ${label} found matching '${prefix}'.`, EXIT_USER_ERROR)
  }
  if (matches.length > 1) {
    throw new CliError(
      `Ambiguous ${label} prefix '${prefix}' (${matches.length} matches).`,
      EXIT_USER_ERROR,
    )
  }
  return matches[0]!
}

export function parseScheduleTime(input: string, now = new Date()): Date | null {
  const trimmed = input.trim().toLowerCase()
  if (!trimmed) return null

  const relMatch = trimmed.match(
    /^in\s+(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/,
  )
  if (relMatch) {
    const amount = Number(relMatch[1])
    const unit = relMatch[2]!
    const mult = unit.startsWith('m') ? 60_000 : unit.startsWith('h') ? 3_600_000 : 86_400_000
    return new Date(now.getTime() + amount * mult)
  }

  const tomorrowMatch = trimmed.match(/^tomorrow(?:\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?)?$/)
  if (tomorrowMatch) {
    const d = new Date(now)
    d.setDate(d.getDate() + 1)
    let hour = tomorrowMatch[1] ? Number(tomorrowMatch[1]) : 9
    const min = tomorrowMatch[2] ? Number(tomorrowMatch[2]) : 0
    const ampm = tomorrowMatch[3]
    if (ampm === 'pm' && hour < 12) hour += 12
    if (ampm === 'am' && hour === 12) hour = 0
    d.setHours(hour, min, 0, 0)
    return d
  }

  const parsed = Date.parse(input.trim())
  if (!Number.isNaN(parsed)) {
    return new Date(parsed)
  }
  return null
}

export function detectMimeFromMagicBytes(
  bytes: Uint8Array,
): 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif' | 'video/mp4' | 'video/webm' | null {
  if (bytes.length < 12) return null
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  // GIF: GIF87a / GIF89a
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return 'image/gif'
  }
  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  // MP4: ....ftyp
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) {
    return 'video/mp4'
  }
  // WEBM: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'video/webm'
  }
  return null
}

export async function editTextInteractive(initialText: string): Promise<string | null> {
  const editor = process.env.EDITOR || process.env.VISUAL
  if (editor) {
    const dir = mkdtempSync(join(tmpdir(), 'cdv-edit-'))
    const file = join(dir, 'draft.md')
    try {
      writeFileSync(file, initialText, 'utf8')
      const proc = Bun.spawnSync(editor.split(/\s+/).concat(file), {
        stdin: 'inherit',
        stdout: 'inherit',
        stderr: 'inherit',
      })
      if (proc.exitCode !== 0) return null
      return readFileSync(file, 'utf8').trimEnd()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  ensureTty()
  const val = await p.text({
    message: 'Edit draft content:',
    initialValue: initialText,
  })
  if (p.isCancel(val)) return null
  return val
}

export function getCurrentRepoFullName(cwd = process.cwd()): string | null {
  const root = getGitRoot(cwd)
  if (!root) return null
  const remote = getOriginRemote(root)
  if (!remote) return null
  return parseGitHubRemote(remote)?.fullName ?? null
}
