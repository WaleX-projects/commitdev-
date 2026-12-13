export const PLATFORMS = ['linkedin', 'x', 'devto', 'hashnode', 'bluesky'] as const
export type Platform = (typeof PLATFORMS)[number]

export const REPO_MODES = ['tag', 'auto'] as const
export type RepoMode = (typeof REPO_MODES)[number]

export const RUN_TRIGGERS = ['tag', 'auto', 'manual'] as const
export type RunTrigger = (typeof RUN_TRIGGERS)[number]

export const RUN_STATUSES = [
  'queued',
  'investigating',
  'waiting_for_user',
  'drafting',
  'ready',
  'failed',
  'cancelled',
] as const
export type RunStatus = (typeof RUN_STATUSES)[number]

export const DRAFT_STATUSES = [
  'draft',
  'approved',
  'rejected',
  'publishing',
  'published',
  'failed',
] as const
export type DraftStatus = (typeof DRAFT_STATUSES)[number]

export const QUESTION_STATUSES = ['pending', 'answered', 'skipped'] as const
export type QuestionStatus = (typeof QUESTION_STATUSES)[number]

export const INTEGRATION_STATUSES = ['active', 'expired', 'revoked'] as const
export type IntegrationStatus = (typeof INTEGRATION_STATUSES)[number]

export const MEDIA_TYPES = ['image', 'video'] as const
export type MediaType = (typeof MEDIA_TYPES)[number]

export const MEDIA_SOURCES = ['user', 'screenshot', 'generated'] as const
export type MediaSource = (typeof MEDIA_SOURCES)[number]

export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export const VIDEO_MIME_TYPES = ['video/mp4', 'video/webm'] as const

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024 // 10 MB
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024 // 50 MB

export const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
}
