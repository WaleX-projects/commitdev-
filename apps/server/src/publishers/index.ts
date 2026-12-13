import type { Platform } from '@commitdev/shared'
import { decryptSecret, encryptSecret } from '../crypto.ts'
import { getServiceSupabase } from '../db.ts'
import { getEnv } from '../env.ts'
import { BlueskyPublisher } from './bluesky.ts'
import { DevtoPublisher } from './devto.ts'
import { HashnodePublisher } from './hashnode.ts'
import { LinkedInPublisher } from './linkedin.ts'
import {
  type DraftRecord,
  type MediaFile,
  PublishError,
  type Publisher,
  withTransientRetry,
} from './types.ts'
import { XPublisher } from './x.ts'

export * from './types.ts'

const publishers: Record<Platform, Publisher> = {
  linkedin: new LinkedInPublisher(),
  x: new XPublisher(),
  devto: new DevtoPublisher(),
  hashnode: new HashnodePublisher(),
  bluesky: new BlueskyPublisher(),
}

export function getPublisher(platform: Platform): Publisher {
  return publishers[platform]
}

/**
 * Atomically claims a draft (`approved` -> `publishing`) and publishes it.
 * Safe against concurrent callers: only one caller can transition `approved` -> `publishing`.
 */
export async function publishApprovedDraft(draftId: string): Promise<{
  published: boolean
  postId?: string
  url?: string
  error?: string
}> {
  const db = getServiceSupabase()
  const env = getEnv()

  // Atomic claim: update only if currently 'approved'
  const { data: claimed, error: claimErr } = await db
    .from('drafts')
    .update({ status: 'publishing', error: null })
    .eq('id', draftId)
    .eq('status', 'approved')
    .select('*')
    .maybeSingle()

  if (claimErr) {
    throw new Error(`Failed to claim draft ${draftId}: ${claimErr.message}`)
  }
  if (!claimed) {
    return { published: false }
  }

  const draft = claimed as DraftRecord

  try {
    if (env.PUBLISH_DRY_RUN === '1') {
      const externalId = `dry-run-${draft.platform}-${draft.id}`
      const url = `dry-run://${draft.platform}/${draft.id}`
      const { data: postRow, error: postErr } = await db
        .from('posts')
        .insert({
          user_id: draft.user_id,
          draft_id: draft.id,
          platform: draft.platform,
          external_id: externalId,
          url,
        })
        .select('id')
        .single()

      if (postErr) throw new Error(postErr.message)

      await db.from('drafts').update({ status: 'published', error: null }).eq('id', draft.id)
      return { published: true, postId: postRow.id as string, url }
    }

    const { data: integration, error: intErr } = await db
      .from('integrations')
      .select('id, credentials_encrypted, status')
      .eq('user_id', draft.user_id)
      .eq('platform', draft.platform)
      .maybeSingle()

    if (intErr || !integration || integration.status !== 'active') {
      throw new PublishError(
        'auth',
        `No active ${draft.platform} integration found; connect ${draft.platform} first`,
      )
    }

    const credentials = JSON.parse(
      decryptSecret(integration.credentials_encrypted as string, env.CREDENTIALS_ENCRYPTION_KEY),
    )

    const { data: mediaRows } = await db.from('media').select('*').eq('draft_id', draft.id)

    const media: MediaFile[] = []
    for (const row of mediaRows ?? []) {
      const { data: signed } = await db.storage
        .from('media')
        .createSignedUrl(row.storage_path as string, 600)
      let bytesData: Uint8Array | undefined
      const { data: blob } = await db.storage.from('media').download(row.storage_path as string)
      if (blob) {
        bytesData = new Uint8Array(await blob.arrayBuffer())
      }
      media.push({
        id: row.id as string,
        type: row.type as 'image' | 'video',
        mimeType: row.mime_type as string,
        bytes: row.bytes as number,
        storagePath: row.storage_path as string,
        signedUrl: signed?.signedUrl,
        data: bytesData,
      })
    }

    const publisher = getPublisher(draft.platform)
    const result = await withTransientRetry(() => publisher.publish({ draft, media, credentials }))

    if (result.refreshedCredentials) {
      await db
        .from('integrations')
        .update({
          credentials_encrypted: encryptSecret(
            JSON.stringify(result.refreshedCredentials),
            env.CREDENTIALS_ENCRYPTION_KEY,
          ),
        })
        .eq('id', integration.id as string)
    }

    const { data: postRow, error: postErr } = await db
      .from('posts')
      .insert({
        user_id: draft.user_id,
        draft_id: draft.id,
        platform: draft.platform,
        external_id: result.externalId,
        url: result.url,
      })
      .select('id')
      .single()

    if (postErr) throw new Error(postErr.message)
    await db.from('drafts').update({ status: 'published', error: null }).eq('id', draft.id)
    return { published: true, postId: postRow.id as string, url: result.url }
  } catch (err) {
    const msg = err instanceof Error ? err.message.slice(0, 1000) : String(err)
    if (err instanceof PublishError && err.kind === 'auth') {
      await db
        .from('integrations')
        .update({ status: 'expired' })
        .eq('user_id', draft.user_id)
        .eq('platform', draft.platform)
    }
    await db.from('drafts').update({ status: 'failed', error: msg }).eq('id', draft.id)
    return { published: false, error: msg }
  }
}
