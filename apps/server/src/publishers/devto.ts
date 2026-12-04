import {
  classifyHttpStatus,
  PublishError,
  type Publisher,
  type PublishInput,
  type PublishResult,
} from './types.ts'

export interface DevtoCredentials {
  api_key: string
  username?: string
}

export class DevtoPublisher implements Publisher {
  readonly platform = 'devto' as const

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async publish(input: PublishInput): Promise<PublishResult> {
    const creds = input.credentials as DevtoCredentials
    if (!creds?.api_key) {
      throw new PublishError('auth', 'Dev.to API key is missing')
    }

    const cover = input.media.find((m) => m.type === 'image' && m.signedUrl)?.signedUrl
    const res = await this.fetchImpl('https://dev.to/api/articles', {
      method: 'POST',
      headers: {
        'api-key': creds.api_key,
        'Content-Type': 'application/json',
        Accept: 'application/vnd.forem.api-v1+json',
      },
      body: JSON.stringify({
        article: {
          title: input.draft.title ?? 'Developer Update',
          body_markdown: input.draft.final_content,
          published: true,
          ...(cover ? { main_image: cover } : {}),
        },
      }),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new PublishError(
        classifyHttpStatus(res.status),
        `Dev.to publish failed (${res.status}): ${text.slice(0, 200)}`,
        res.status,
      )
    }

    const data = (await res.json()) as { id: number; url: string }
    return {
      externalId: String(data.id),
      url: data.url,
    }
  }
}
