import { describe, expect, it } from 'bun:test'
import { LinkedInPublisher } from './linkedin.ts'

describe('LinkedInPublisher', () => {
  it('uses the currently supported LinkedIn API version when publishing', async () => {
    const seenHeaders: { version: string | null } = { version: null }
    const fetchImpl: typeof fetch = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        seenHeaders.version = new Headers(init?.headers).get('LinkedIn-Version')
        return new Response(null, {
          status: 201,
          headers: { 'x-restli-id': 'urn:li:share:test' },
        })
      },
      { preconnect: fetch.preconnect },
    )
    const publisher = new LinkedInPublisher(fetchImpl)

    await publisher.publish({
      draft: {
        id: 'draft-id',
        user_id: 'user-id',
        platform: 'linkedin',
        title: null,
        final_content: 'A test post',
        is_suggestion: false,
        status: 'draft',
      },
      media: [],
      credentials: { access_token: 'test-token', person_urn: 'urn:li:person:123' },
    })

    expect(seenHeaders.version).toBe('202611')
  })
})
