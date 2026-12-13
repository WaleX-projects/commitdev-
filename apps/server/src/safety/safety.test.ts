import { describe, expect, it } from 'bun:test'
import { findSimilarPost, jaccardSimilarity, validateDraftRules } from './rules.ts'
import { scanSecrets } from './secrets.ts'

describe('scanSecrets', () => {
  it('detects AWS keys', () => {
    const res = scanSecrets('key is AKIAIOSFODNN7EXAMPLE')
    expect(res.hasSecrets).toBe(true)
    expect(res.types).toContain('AWS_KEY')
    expect(res.redacted).not.toContain('AKIAIOSFODNN7EXAMPLE')
    expect(res.redacted).toContain('[REDACTED:AWS_KEY]')
  })

  it('detects GitHub tokens', () => {
    const res = scanSecrets('token: ghp_1234567890abcdef1234567890abcdef1234')
    expect(res.hasSecrets).toBe(true)
    expect(res.types).toContain('GITHUB_TOKEN')
    expect(res.redacted).toContain('[REDACTED:GITHUB_TOKEN]')
  })

  it('detects Anthropic/OpenAI keys', () => {
    const ant = scanSecrets('ANTHROPIC_API_KEY=sk-ant-api03-abcdef1234567890abcdef1234567890')
    expect(ant.hasSecrets).toBe(true)
    expect(ant.types).toContain('LLM_API_KEY')

    const oai = scanSecrets('sk-proj-abcdefghijklmnopqrstuvwxyz123456')
    expect(oai.hasSecrets).toBe(true)
    expect(oai.types).toContain('LLM_API_KEY')
  })

  it('detects Stripe keys', () => {
    const res = scanSecrets('stripe = sk_live_51AbCdEfGhIjKlMnOpQrStUvWxYz')
    expect(res.hasSecrets).toBe(true)
    expect(res.types).toContain('STRIPE_KEY')
  })

  it('detects Slack tokens', () => {
    const res = scanSecrets('xoxb-123456789012-1234567890123-abcdef1234567890')
    expect(res.hasSecrets).toBe(true)
    expect(res.types).toContain('SLACK_TOKEN')
  })

  it('detects JWTs', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6IkpvaG4gRG9lIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'
    const res = scanSecrets(`Bearer ${jwt}`)
    expect(res.hasSecrets).toBe(true)
    expect(res.types).toContain('JWT')
    expect(res.redacted).toBe('Bearer [REDACTED:JWT]')
  })

  it('detects private key blocks', () => {
    const pem = '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----'
    const res = scanSecrets(pem)
    expect(res.hasSecrets).toBe(true)
    expect(res.types).toContain('PRIVATE_KEY')
    expect(res.redacted).toBe('[REDACTED:PRIVATE_KEY]')
  })

  it('detects .env secrets and high-entropy assignments', () => {
    const envLine = scanSecrets('DATABASE_SECRET=aB9$kLmN2pQrStUvWxYz0123456789+/')
    expect(envLine.hasSecrets).toBe(true)

    const generic = scanSecrets('api_key: "9fK2mP8qR5tV7wX1yZ3bC6dF0gH4jL8nQ2sT5v"')
    expect(generic.hasSecrets).toBe(true)
  })

  it('does not flag normal text or placeholders', () => {
    const clean = scanSecrets(
      'We shipped faster builds today! API_KEY=your_api_key_here_example_value and https://example.com/docs',
    )
    expect(clean.hasSecrets).toBe(false)
    expect(clean.matches).toEqual([])
  })
})

describe('validateDraftRules', () => {
  it('enforces X length with URL counting as 23 and max 2 hashtags', () => {
    const ok = validateDraftRules(
      {
        platform: 'x',
        content: 'Shipped a new CLI! https://example.com/very/long/url/that/counts/as/23 #dev #cli',
      },
      false,
    )
    expect(ok).toEqual([])

    const tooManyTags = validateDraftRules(
      { platform: 'x', content: 'Hello #one #two #three' },
      false,
    )
    expect(tooManyTags.some((e) => e.includes('hashtags'))).toBe(true)
  })

  it('enforces LinkedIn hook <= 140 and no markdown headings', () => {
    const bad = validateDraftRules(
      {
        platform: 'linkedin',
        content: '## Heading\nBody text here.',
      },
      false,
    )
    expect(bad.some((e) => e.includes('markdown headings'))).toBe(true)
  })

  it('enforces Bluesky post and thread limits', () => {
    const tooLong = validateDraftRules({ platform: 'bluesky', content: 'a'.repeat(301) }, false)
    expect(tooLong.some((error) => error.includes('max 300'))).toBe(true)

    const tooManyPosts = validateDraftRules(
      { platform: 'bluesky', content: Array(7).fill('short post').join('\n---\n') },
      false,
    )
    expect(tooManyPosts.some((error) => error.includes('maximum 6'))).toBe(true)

    expect(
      validateDraftRules({ platform: 'bluesky', content: 'A short post #BuildInPublic' }, false),
    ).toEqual([])
  })

  it('enforces private repo max 3 lines per code block', () => {
    const content = `${'word '.repeat(310)}\n\n## Details\n\n\`\`\`ts\n1\n2\n3\n4\n\`\`\``
    const errs = validateDraftRules({ platform: 'devto', title: 'Test', content }, true)
    expect(errs.some((e) => e.includes('Private repo rule'))).toBe(true)

    const okPublic = validateDraftRules({ platform: 'devto', title: 'Test', content }, false)
    expect(okPublic).toEqual([])
  })

  it('computes duplicate-story Jaccard similarity', () => {
    const a = 'We built a fast TypeScript CLI with Bun and Supabase realtime'
    const b = 'We built a fast TypeScript CLI using Bun and Supabase realtime'
    expect(jaccardSimilarity(a, b)).toBeGreaterThanOrEqual(0.6)
    const match = findSimilarPost(a, [{ url: 'https://x.com/1', content: b }])
    expect(match?.url).toBe('https://x.com/1')
  })
})
