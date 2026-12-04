import {
  classifyHttpStatus,
  PublishError,
  type Publisher,
  type PublishInput,
  type PublishResult,
} from './types.ts'

export interface HashnodeCredentials {
  api_key: string
  publication_id: string
}

const PUBLISH_MUTATION = `
mutation PublishPost($input: PublishPostInput!) {
  publishPost(input: $input) {
    post {
      id
      url
    }
  }
}
`

export class HashnodePublisher implements Publisher {
  readonly platform = 'hashnode' as const

  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async publish(input: PublishInput): Promise<PublishResult> {
    const creds = input.credentials as HashnodeCredentials
    if (!creds?.api_key || !creds?.publication_id) {
      throw new PublishError('auth', 'Hashnode API key or publication ID is missing')
    }

    const cover = input.media.find((m) => m.type === 'image' && m.signedUrl)?.signedUrl
    const res = await this.fetchImpl('https://gql.hashnode.com', {
      method: 'POST',
      headers: {
        Authorization: creds.api_key,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query: PUBLISH_MUTATION,
        variables: {
          input: {
            title: input.draft.title ?? 'Developer Update',
            contentMarkdown: input.draft.final_content,
            publicationId: creds.publication_id,
            ...(cover ? { coverImageOptions: { coverImageURL: cover } } : {}),
          },
        },
      }),
    })

    if (!res.ok) {
      throw new PublishError(
        classifyHttpStatus(res.status),
        `Hashnode publish failed (${res.status})`,
        res.status,
      )
    }

    const body = (await res.json()) as {
      data?: { publishPost?: { post?: { id: string; url: string } } }
      errors?: Array<{ message: string }>
    }

    if (body.errors?.length) {
      const msg = body.errors.map((e) => e.message).join('; ')
      const kind = msg.toLowerCase().includes('unauthorized') ? 'auth' : 'validation'
      throw new PublishError(kind, `Hashnode GraphQL error: ${msg}`)
    }

    const post = body.data?.publishPost?.post
    if (!post) {
      throw new PublishError('transient', 'Hashnode returned no post object')
    }

    return {
      externalId: post.id,
      url: post.url,
    }
  }
}
