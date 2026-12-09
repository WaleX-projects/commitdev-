import { getEnv } from '../env.ts'
import {
  classifyHttpStatus,
  PublishError,
  type Publisher,
  type PublishInput,
  type PublishResult,
} from './types.ts'

const LINKEDIN_API_VERSION = '202611'

/**
 * Escapes characters reserved by LinkedIn's Little Text format so /rest/posts
 * does not truncate commentary at unescaped parentheses, brackets, or symbols.
 * Keeps valid #hashtags unescaped so LinkedIn still indexes them.
 */
export function formatLinkedInCommentary(text: string): string {
  return text
    .replace(/([\\|{}@[\]()<>#*~_])/g, '\\$1')
    .replace(/(^|\s)\\#([A-Za-z0-9_]+)/g, '$1#$2')
    .trim()
}

export interface LinkedInCredentials {
  access_token: string
  refresh_token?: string
  expires_at?: number
  person_urn: string // e.g. urn:li:person:...
}

export class LinkedInPublisher implements Publisher {
  readonly platform = 'linkedin' as const

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async maybeRefresh(creds: LinkedInCredentials): Promise<LinkedInCredentials> {
    if (!creds.refresh_token || !creds.expires_at || creds.expires_at > Date.now() + 60_000) {
      return creds
    }
    const env = getEnv()
    if (!env.LINKEDIN_CLIENT_ID || !env.LINKEDIN_CLIENT_SECRET) {
      return creds
    }
    const res = await this.fetchImpl('https://www.linkedin.com/oauth/v2/accessToken', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: creds.refresh_token,
        client_id: env.LINKEDIN_CLIENT_ID,
        client_secret: env.LINKEDIN_CLIENT_SECRET,
      }),
    })
    if (!res.ok) {
      throw new PublishError('auth', `LinkedIn token refresh failed (${res.status})`, res.status)
    }
    const body = (await res.json()) as {
      access_token: string
      expires_in: number
      refresh_token?: string
    }
    return {
      ...creds,
      access_token: body.access_token,
      refresh_token: body.refresh_token ?? creds.refresh_token,
      expires_at: Date.now() + body.expires_in * 1000,
    }
  }

  private async uploadImage(
    token: string,
    personUrn: string,
    bytes: Uint8Array,
    mimeType: string,
  ): Promise<string> {
    const initRes = await this.fetchImpl(
      'https://api.linkedin.com/rest/images?action=initializeUpload',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'LinkedIn-Version': LINKEDIN_API_VERSION,
          'X-Restli-Protocol-Version': '2.0.0',
        },
        body: JSON.stringify({
          initializeUploadRequest: { owner: personUrn },
        }),
      },
    )
    if (!initRes.ok) {
      throw new PublishError(
        classifyHttpStatus(initRes.status),
        `LinkedIn image upload init failed (${initRes.status})`,
        initRes.status,
      )
    }
    const initBody = (await initRes.json()) as {
      value: { uploadUrl: string; image: string }
    }
    const putRes = await this.fetchImpl(initBody.value.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': mimeType },
      body: Buffer.from(bytes),
    })
    if (!putRes.ok) {
      throw new PublishError(
        classifyHttpStatus(putRes.status),
        `LinkedIn image binary upload failed (${putRes.status})`,
        putRes.status,
      )
    }
    return initBody.value.image
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const rawCreds = input.credentials as LinkedInCredentials
    if (!rawCreds?.access_token || !rawCreds?.person_urn) {
      throw new PublishError('auth', 'LinkedIn credentials are incomplete; reconnect LinkedIn')
    }

    const creds = await this.maybeRefresh(rawCreds)
    const firstImage = input.media.find((m) => m.type === 'image' && m.data)
    let imageUrn: string | undefined
    if (firstImage?.data) {
      imageUrn = await this.uploadImage(
        creds.access_token,
        creds.person_urn,
        firstImage.data,
        firstImage.mimeType,
      )
    }

    const payload: Record<string, unknown> = {
      author: creds.person_urn,
      commentary: formatLinkedInCommentary(input.draft.final_content),
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    }

    if (imageUrn) {
      payload.content = { media: { id: imageUrn } }
    }

    const res = await this.fetchImpl('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${creds.access_token}`,
        'Content-Type': 'application/json',
        'LinkedIn-Version': LINKEDIN_API_VERSION,
        'X-Restli-Protocol-Version': '2.0.0',
      },
      body: JSON.stringify(payload),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new PublishError(
        classifyHttpStatus(res.status),
        `LinkedIn publish failed (${res.status}): ${text.slice(0, 200)}`,
        res.status,
      )
    }

    const postId = res.headers.get('x-restli-id') ?? `urn:li:share:${Date.now()}`
    return {
      externalId: postId,
      url: `https://www.linkedin.com/feed/update/${encodeURIComponent(postId)}`,
      refreshedCredentials: creds !== rawCreds ? creds : undefined,
    }
  }
}