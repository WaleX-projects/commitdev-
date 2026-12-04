import { PLATFORMS, type Platform } from './constants.ts'

export interface ParsedCommitTags {
  triggered: boolean
  platforms: Platform[]
}

const TRIGGER_TAGS = new Set(['post', 'commitdev'])
const SKIP_TAG = 'skip commitdev'
const PLATFORM_SET = new Set<string>(PLATFORMS)

/**
 * Parses commit messages for CommitDev bracketed tags.
 * `[skip commitdev]` suppresses triggering and platform tags for that commit.
 */
export function parseCommitTags(messages: string[]): ParsedCommitTags {
  let triggered = false
  const platforms: Platform[] = []
  const seenPlatforms = new Set<Platform>()

  for (const message of messages) {
    const tokens: string[] = []
    const regex = /\[([^\]]+)\]/g
    let match: RegExpExecArray | null = regex.exec(message)
    while (match !== null) {
      const token = match[1]?.trim().toLowerCase()
      if (token) {
        tokens.push(token)
      }
      match = regex.exec(message)
    }

    if (tokens.includes(SKIP_TAG)) {
      continue
    }

    for (const token of tokens) {
      if (TRIGGER_TAGS.has(token)) {
        triggered = true
      } else if (PLATFORM_SET.has(token)) {
        const platform = token as Platform
        if (!seenPlatforms.has(platform)) {
          seenPlatforms.add(platform)
          platforms.push(platform)
        }
      }
    }
  }

  return { triggered, platforms }
}

export function resolvePlatforms(
  parsedPlatforms: Platform[],
  defaultPlatforms: Platform[],
): Platform[] {
  if (parsedPlatforms.length > 0) {
    return parsedPlatforms
  }
  return defaultPlatforms.length > 0 ? defaultPlatforms : ['linkedin']
}
