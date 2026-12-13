import { setTimeout as sleep } from 'node:timers/promises'
import type { Platform } from '@commitdev/shared'

export interface DraftRecord {
  id: string
  user_id: string
  platform: Platform
  title: string | null
  final_content: string
  is_suggestion: boolean
  status: string
}

export interface MediaFile {
  id: string
  type: 'image' | 'video'
  mimeType: string
  bytes: number
  storagePath: string
  signedUrl?: string
  data?: Uint8Array
}

export interface PublishInput {
  draft: DraftRecord
  media: MediaFile[]
  credentials: unknown
}

export interface PublishResult {
  externalId: string
  url: string
  refreshedCredentials?: unknown
}

export interface Publisher {
  platform: Platform
  publish(input: PublishInput): Promise<PublishResult>
}

export type PublishErrorKind = 'auth' | 'rate-limit' | 'validation' | 'transient'

export class PublishError extends Error {
  constructor(
    public readonly kind: PublishErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message)
    this.name = 'PublishError'
  }
}

export function classifyHttpStatus(status: number): PublishErrorKind {
  if (status === 401 || status === 403) return 'auth'
  if (status === 429) return 'rate-limit'
  if (status >= 400 && status < 500) return 'validation'
  return 'transient'
}

export async function withTransientRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastErr: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastErr = err
      const isTransient = err instanceof PublishError && err.kind === 'transient'
      if (!isTransient || attempt === maxAttempts) {
        throw err
      }
      await sleep(250 * 2 ** (attempt - 1))
    }
  }
  throw lastErr
}
