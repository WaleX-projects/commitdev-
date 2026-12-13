import { Agent } from '@atproto/api'
import { getBlueskyOAuthClient } from '../bluesky-oauth.ts'
import { PublishError, type Publisher, type PublishInput, type PublishResult } from './types.ts'

interface BlueskyCredentials {
  did: string
}

export class BlueskyPublisher implements Publisher {
  readonly platform = 'bluesky' as const

  async publish(input: PublishInput): Promise<PublishResult> {
    const credentials = input.credentials as BlueskyCredentials
    if (!credentials?.did) {
      throw new PublishError('auth', 'Bluesky account DID is missing; reconnect Bluesky')
    }

    if (input.media.some((media) => media.type === 'video')) {
      throw new PublishError('validation', 'Bluesky posts do not support video attachments yet')
    }

    const images = input.media.filter((media) => media.type === 'image')
    if (images.length > 4) {
      throw new PublishError('validation', 'Bluesky posts can include at most 4 images')
    }
    const session = await getBlueskyOAuthClient().restore(credentials.did)
    const agent = new Agent(session)
    const embed =
      images.length > 0
        ? {
            $type: 'app.bsky.embed.images' as const,
            images: await Promise.all(
              images.map(async (image) => {
                if (!image.data) {
                  throw new PublishError(
                    'validation',
                    'Could not load Bluesky image attachment data',
                  )
                }
                const uploaded = await agent.uploadBlob(image.data, {
                  encoding: image.mimeType,
                })
                return { alt: '', image: uploaded.data.blob }
              }),
            ),
          }
        : undefined

    const parts = input.draft.final_content
      .split(/\r?\n---\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean)

    if (parts.length === 0 || parts.length > 6) {
      throw new PublishError('validation', 'Bluesky supports threads of 1 to 6 non-empty posts')
    }

    let firstPost: { uri: string; cid: string } | undefined
    let parent: { uri: string; cid: string } | undefined

    for (const [index, text] of parts.entries()) {
      const post = await agent.post({
        text,
        ...(index === 0 && embed ? { embed } : {}),
        ...(firstPost && parent ? { reply: { root: firstPost, parent } } : {}),
      })
      if (!firstPost) firstPost = post
      parent = post
    }

    if (!firstPost) {
      throw new PublishError('validation', 'Bluesky post content is empty')
    }

    const recordKey = firstPost.uri.split('/').at(-1)
    if (!recordKey) {
      throw new PublishError('transient', 'Bluesky returned an invalid post URI')
    }

    return {
      externalId: firstPost.uri,
      url: `https://bsky.app/profile/${encodeURIComponent(credentials.did)}/post/${encodeURIComponent(recordKey)}`,
    }
  }
}
