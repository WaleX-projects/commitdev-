import { getEnv } from '../env.ts'
import {
  classifyHttpStatus,
  PublishError,
  type Publisher,
  type PublishInput,
  type PublishResult,
} from './types.ts'

export interface XCredentials {
  access_token: string
  refresh_token?: string
  expires_at?: number
  username?: string
}

export class XPublisher implements Publisher {
  readonly platform = 'x' as const

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  private async maybeRefresh(creds: XCredentials): Promise<XCredentials> {
    if (!creds.refresh_token || !creds.expires_at || creds.expires_at > Date.now() + 60_000) {
      return creds
    }
    const env = getEnv()
    if (!env.X_CLIENT_ID) return creds

    const headers: Record<string, string> = {
      'Content-Type': 'application/x-www-form-urlencoded',
    }
    if (env.X_CLIENT_SECRET) {
      const basic = Buffer.from(`${env.X_CLIENT_ID}:${env.X_CLIENT_SECRET}`).toString('base64')
      headers.Authorization = `Basic ${basic}`
    }

    const res = await this.fetchImpl('https://api.x.com/2/oauth2/token', {
      method: 'POST',
      headers,
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: creds.refresh_token,
        client_id: env.X_CLIENT_ID,
      }),
    })
    if (!res.ok) {
      throw new PublishError('auth', `X token refresh failed (${res.status})`, res.status)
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

  private async uploadMedia(token: string, bytes: Uint8Array, mimeType: string): Promise<string> {
    const form = new FormData()
    form.append('media', new Blob([Buffer.from(bytes)], { type: mimeType }))
    const res = await this.fetchImpl('https://upload.twitter.com/1.1/media/upload.json', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    })
    if (!res.ok) {
      throw new PublishError(
        classifyHttpStatus(res.status),
        `X media upload failed (${res.status})`,
        res.status,
      )
    }
    const data = (await res.json()) as { media_id_string: string }
    return data.media_id_string
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const rawCreds = input.credentials as XCredentials
    if (!rawCreds?.access_token) {
      throw new PublishError('auth', 'X credentials are missing; reconnect X')
    }
    const creds = await this.maybeRefresh(rawCreds)

    const parts = input.draft.final_content
      .split(/\r?\n---\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)

    if (parts.length === 0) {
      throw new PublishError('validation', 'X post content is empty')
    }

    let firstMediaId: string | undefined
    const firstImage = input.media.find((m) => m.type === 'image' && m.data)
    if (firstImage?.data) {
      firstMediaId = await this.uploadMedia(
        creds.access_token,
        firstImage.data,
        firstImage.mimeType,
      )
    }

    let replyToId: string | undefined
    let firstTweetId = ''

    for (let i = 0; i < parts.length; i++) {
      const body: Record<string, unknown> = { text: parts[i] }
      if (i === 0 && firstMediaId) {
        body.media = { media_ids: [firstMediaId] }
      }
      if (replyToId) {
        body.reply = { in_reply_to_tweet_id: replyToId }
      }

      const res = await this.fetchImpl('https://api.x.com/2/tweets', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${creds.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new PublishError(
          classifyHttpStatus(res.status),
          `X publish failed (${res.status}): ${text.slice(0, 200)}`,
          res.status,
        )
      }

      const data = (await res.json()) as { data: { id: string } }
      if (i === 0) firstTweetId = data.data.id
      replyToId = data.data.id
    }

    const handle = creds.username ?? 'i'
    return {
      externalId: firstTweetId,
      url: `https://x.com/${handle}/status/${firstTweetId}`,
      refreshedCredentials: creds !== rawCreds ? creds : undefined,
    }
  }
}
