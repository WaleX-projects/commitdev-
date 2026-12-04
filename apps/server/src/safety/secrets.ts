export type SecretType =
  | 'AWS_KEY'
  | 'GITHUB_TOKEN'
  | 'LLM_API_KEY'
  | 'STRIPE_KEY'
  | 'SLACK_TOKEN'
  | 'JWT'
  | 'PRIVATE_KEY'
  | 'ENV_SECRET'
  | 'HIGH_ENTROPY_SECRET'

export interface SecretMatch {
  type: SecretType
  start: number
  end: number
}

export interface SecretScanResult {
  hasSecrets: boolean
  matches: SecretMatch[]
  types: SecretType[]
  redacted: string
}

export function shannonEntropy(input: string): number {
  if (input.length === 0) return 0
  const counts = new Map<string, number>()
  for (const ch of input) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1)
  }
  let entropy = 0
  for (const count of counts.values()) {
    const p = count / input.length
    entropy -= p * Math.log2(p)
  }
  return entropy
}

function isPlaceholder(val: string): boolean {
  const lower = val.toLowerCase()
  return (
    lower.includes('example') ||
    lower.includes('placeholder') ||
    lower.includes('changeme') ||
    lower.includes('your_') ||
    lower.includes('xxxx') ||
    lower.startsWith('http://') ||
    lower.startsWith('https://')
  )
}

interface PatternRule {
  type: SecretType
  regex: RegExp
  validate?: (fullMatch: string, group1?: string) => boolean
  replaceGroup1?: boolean
}

const RULES: PatternRule[] = [
  {
    type: 'PRIVATE_KEY',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    type: 'PRIVATE_KEY',
    regex: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g,
  },
  {
    type: 'AWS_KEY',
    regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    type: 'GITHUB_TOKEN',
    regex: /\b(?:ghp_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{20,}|gh[ousr]_[A-Za-z0-9]{30,})\b/g,
  },
  {
    type: 'LLM_API_KEY',
    regex: /\b(?:sk-ant-[A-Za-z0-9_-]{20,}|sk-proj-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,})\b/g,
  },
  {
    type: 'STRIPE_KEY',
    regex: /\b(?:sk_live_|rk_live_|whsec_)[0-9A-Za-z]{16,}\b/g,
  },
  {
    type: 'SLACK_TOKEN',
    regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
  },
  {
    type: 'JWT',
    regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  },
  {
    type: 'ENV_SECRET',
    regex: /^[ \t]*(?:export[ \t]+)?[A-Z][A-Z0-9_]{2,}[ \t]*=[ \t]*["']?([^\s"'#]{16,})["']?/gm,
    replaceGroup1: true,
    validate: (_full, val) => Boolean(val && !isPlaceholder(val) && shannonEntropy(val) >= 3.3),
  },
  {
    type: 'HIGH_ENTROPY_SECRET',
    regex:
      /\b(?:api[_-]?key|apikey|secret|token|password|passwd|auth[_-]?token|credentials?|private[_-]?key)\s*[:=]\s*["']?([A-Za-z0-9+/=_-]{32,})["']?/gi,
    replaceGroup1: true,
    validate: (_full, val) => Boolean(val && !isPlaceholder(val) && shannonEntropy(val) >= 3.5),
  },
]

export function scanSecrets(text: string): SecretScanResult {
  const spans: Array<{ type: SecretType; start: number; end: number }> = []

  for (const rule of RULES) {
    rule.regex.lastIndex = 0
    let match: RegExpExecArray | null = rule.regex.exec(text)
    while (match !== null) {
      const full = match[0]
      const g1 = match[1]
      if (!rule.validate || rule.validate(full, g1)) {
        if (rule.replaceGroup1 && g1 !== undefined) {
          const offset = full.indexOf(g1)
          const start = match.index + offset
          spans.push({ type: rule.type, start, end: start + g1.length })
        } else {
          spans.push({ type: rule.type, start: match.index, end: match.index + full.length })
        }
      }
      match = rule.regex.exec(text)
    }
  }

  if (spans.length === 0) {
    return { hasSecrets: false, matches: [], types: [], redacted: text }
  }

  // Sort and merge overlapping spans (keep earlier/more-specific match)
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged: typeof spans = []
  for (const span of spans) {
    const prev = merged[merged.length - 1]
    if (!prev || span.start >= prev.end) {
      merged.push(span)
    }
  }

  let redacted = ''
  let cursor = 0
  const typeSet = new Set<SecretType>()
  for (const span of merged) {
    redacted += text.slice(cursor, span.start)
    redacted += `[REDACTED:${span.type}]`
    cursor = span.end
    typeSet.add(span.type)
  }
  redacted += text.slice(cursor)

  return {
    hasSecrets: true,
    matches: merged,
    types: [...typeSet],
    redacted,
  }
}
