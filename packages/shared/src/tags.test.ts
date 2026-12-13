import { describe, expect, it } from 'bun:test'
import { parseCommitTags, resolvePlatforms } from './tags.ts'

describe('parseCommitTags', () => {
  it('detects [post] and [commitdev] case-insensitively', () => {
    expect(parseCommitTags(['feat: add login [post]'])).toEqual({
      triggered: true,
      platforms: [],
    })
    expect(parseCommitTags(['fix: bug [COMMITDEV]'])).toEqual({
      triggered: true,
      platforms: [],
    })
    expect(parseCommitTags(['[PoSt] refactor worker'])).toEqual({
      triggered: true,
      platforms: [],
    })
  })

  it('extracts platform tags and deduplicates them', () => {
    expect(parseCommitTags(['feat: ship it [post] [x] [LinkedIn] [X]'])).toEqual({
      triggered: true,
      platforms: ['x', 'linkedin'],
    })
    expect(parseCommitTags(['writeup [commitdev] [devto] [HashNode]'])).toEqual({
      triggered: true,
      platforms: ['devto', 'hashnode'],
    })
    expect(parseCommitTags(['ship it [post] [bluesky]'])).toEqual({
      triggered: true,
      platforms: ['bluesky'],
    })
  })

  it('ignores unknown bracketed tokens', () => {
    expect(parseCommitTags(['[WIP] [skip ci] chore: update deps'])).toEqual({
      triggered: false,
      platforms: [],
    })
    expect(parseCommitTags(['[WIP] feat: auth [post] [JIRA-123]'])).toEqual({
      triggered: true,
      platforms: [],
    })
  })

  it('suppresses triggering for a commit containing [skip commitdev]', () => {
    expect(parseCommitTags(['feat: secret [post] [x] [skip commitdev]'])).toEqual({
      triggered: false,
      platforms: [],
    })
    expect(parseCommitTags(['[SKIP COMMITDEV]\n\n[commitdev]'])).toEqual({
      triggered: false,
      platforms: [],
    })
  })

  it('handles multi-commit ranges where one commit is skipped and another triggers', () => {
    const result = parseCommitTags([
      'chore: wip [post] [x] [skip commitdev]',
      'feat: public release [post] [linkedin]',
      'docs: update readme [devto]',
    ])
    expect(result).toEqual({
      triggered: true,
      platforms: ['linkedin', 'devto'],
    })
  })

  it('returns false when messages are empty or untagged', () => {
    expect(parseCommitTags([])).toEqual({ triggered: false, platforms: [] })
    expect(parseCommitTags(['normal commit message'])).toEqual({
      triggered: false,
      platforms: [],
    })
  })

  it('resolves default platforms when none are specified', () => {
    expect(resolvePlatforms([], ['x', 'devto'])).toEqual(['x', 'devto'])
    expect(resolvePlatforms(['hashnode'], ['x', 'devto'])).toEqual(['hashnode'])
    expect(resolvePlatforms([], [])).toEqual(['linkedin'])
  })
})
