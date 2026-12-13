import type { Platform } from '@commitdev/shared'

export interface DraftValidationInput {
  platform: Platform
  title?: string | null
  content: string
}

const URL_REGEX = /https?:\/\/\S+/g
const HASHTAG_REGEX = /(^|\s)#([A-Za-z0-9_]+)/g
const EMOJI_REGEX = /\p{Extended_Pictographic}/gu

function countXLength(text: string): number {
  const withoutUrls = text.replace(URL_REGEX, 'x'.repeat(23))
  return [...withoutUrls].length
}

function countHashtags(text: string): number {
  const matches = text.match(HASHTAG_REGEX)
  return matches ? matches.length : 0
}

function countEmojis(text: string): number {
  const matches = text.match(EMOJI_REGEX)
  return matches ? matches.length : 0
}

function countWords(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

function checkPrivateCodeBlocks(content: string): string | null {
  const fenceRegex = /```[^\n]*\n([\s\S]*?)```/g
  let match: RegExpExecArray | null = fenceRegex.exec(content)
  while (match !== null) {
    const body = match[1] ?? ''
    const lines = body.replace(/\n$/, '').split('\n')
    if (lines.length > 3) {
      return `Private repo rule: code block has ${lines.length} lines (maximum 3 lines allowed for private repos)`
    }
    match = fenceRegex.exec(content)
  }
  return null
}

export function validateDraftRules(draft: DraftValidationInput, isPrivateRepo: boolean): string[] {
  const errors: string[] = []
  const content = draft.content.trim()

  if (!content) {
    errors.push('Draft content must not be empty')
    return errors
  }

  const emojis = countEmojis(content)
  if (emojis > 3) {
    errors.push(`Too many emojis (${emojis}); maximum 3 allowed`)
  }

  if (isPrivateRepo) {
    const codeErr = checkPrivateCodeBlocks(content)
    if (codeErr) errors.push(codeErr)
  }

  if (draft.platform === 'x') {
    const parts = content.split(/\r?\n---\r?\n/)
    if (parts.length > 6) {
      errors.push(`X thread has ${parts.length} posts; maximum 6 allowed`)
    }
    parts.forEach((part, idx) => {
      const len = countXLength(part.trim())
      if (len > 280) {
        errors.push(`X post #${idx + 1} is ${len} chars (max 280 counting URLs as 23)`)
      }
    })
    const hashtags = countHashtags(content)
    if (hashtags > 2) {
      errors.push(`X allows at most 2 hashtags (found ${hashtags})`)
    }
  } else if (draft.platform === 'bluesky') {
    const parts = content.split(/\r?\n---\r?\n/)
    if (parts.length > 6) {
      errors.push(`Bluesky thread has ${parts.length} posts; maximum 6 allowed`)
    }
    parts.forEach((part, idx) => {
      const length = [...part.trim()].length
      if (length > 300) {
        errors.push(`Bluesky post #${idx + 1} is ${length} characters (max 300)`)
      }
    })
    const hashtags = countHashtags(content)
    if (hashtags > 2) {
      errors.push(`Bluesky allows at most 2 hashtags (found ${hashtags})`)
    }
  } else if (draft.platform === 'linkedin') {
    if (content.length > 3000) {
      errors.push(`LinkedIn post is ${content.length} chars (max 3000)`)
    }
    const firstLine = content.split(/\r?\n/)[0] ?? ''
    if (firstLine.length > 140) {
      errors.push(`LinkedIn first line hook is ${firstLine.length} chars (max 140)`)
    }
    const hashtags = countHashtags(content)
    if (hashtags > 5) {
      errors.push(`LinkedIn allows at most 5 hashtags (found ${hashtags})`)
    }
    if (/^#{1,6}\s/m.test(content)) {
      errors.push('LinkedIn posts must not contain markdown headings (#)')
    }
  } else if (draft.platform === 'devto' || draft.platform === 'hashnode') {
    const title = (draft.title ?? '').trim()
    if (!title) {
      errors.push(`${draft.platform} requires a non-empty title`)
    } else if (title.length > 100) {
      errors.push(`${draft.platform} title is ${title.length} chars (max 100)`)
    }
    const words = countWords(content)
    if (words < 300 || words > 1200) {
      errors.push(`${draft.platform} article has ${words} words (must be 300-1200 words)`)
    }
    if (!/^##\s+\S/m.test(content)) {
      errors.push(`${draft.platform} article must contain at least one ## section heading`)
    }
    const hashtags = countHashtags(content)
    if (hashtags > 4) {
      errors.push(`${draft.platform} allows at most 4 tags (found ${hashtags})`)
    }
  }

  return errors
}

function tokenize(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2)
  return new Set(words)
}

export function jaccardSimilarity(a: string, b: string): number {
  const setA = tokenize(a)
  const setB = tokenize(b)
  if (setA.size === 0 && setB.size === 0) return 0
  let intersection = 0
  for (const token of setA) {
    if (setB.has(token)) intersection += 1
  }
  const union = setA.size + setB.size - intersection
  return union === 0 ? 0 : intersection / union
}

export function findSimilarPost(
  content: string,
  recentPosts: Array<{ url: string | null; content: string }>,
  threshold = 0.6,
): { url: string | null; similarity: number } | null {
  for (const post of recentPosts) {
    const sim = jaccardSimilarity(content, post.content)
    if (sim >= threshold) {
      return { url: post.url, similarity: sim }
    }
  }
  return null
}
