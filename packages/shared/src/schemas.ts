import { z } from 'zod'
import {
  DRAFT_STATUSES,
  IMAGE_MIME_TYPES,
  INTEGRATION_STATUSES,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MEDIA_SOURCES,
  MEDIA_TYPES,
  PLATFORMS,
  QUESTION_STATUSES,
  REPO_MODES,
  RUN_STATUSES,
  RUN_TRIGGERS,
  VIDEO_MIME_TYPES,
} from './constants.ts'

export const PlatformSchema = z.enum(PLATFORMS)
export const RepoModeSchema = z.enum(REPO_MODES)
export const RunTriggerSchema = z.enum(RUN_TRIGGERS)
export const RunStatusSchema = z.enum(RUN_STATUSES)
export const DraftStatusSchema = z.enum(DRAFT_STATUSES)
export const QuestionStatusSchema = z.enum(QUESTION_STATUSES)
export const IntegrationStatusSchema = z.enum(INTEGRATION_STATUSES)
export const MediaTypeSchema = z.enum(MEDIA_TYPES)
export const MediaSourceSchema = z.enum(MEDIA_SOURCES)

export const ApiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
})
export type ApiError = z.infer<typeof ApiErrorSchema>

// Health
export const HealthResponseSchema = z.object({
  ok: z.literal(true),
  version: z.string(),
  dryRun: z.boolean(),
})

// Device auth flow
export const DeviceStartResponseSchema = z.object({
  device_code: z.string(),
  user_code: z.string(),
  verification_url: z.string().url(),
  interval: z.number().int().positive(),
  expires_in: z.number().int().positive(),
})

export const DevicePollRequestSchema = z.object({
  device_code: z.string().min(1),
})

export const DevicePollResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('pending') }),
  z.object({ status: z.literal('expired') }),
  z.object({
    status: z.literal('approved'),
    refresh_token: z.string().min(1),
  }),
])

export const DeviceApproveRequestSchema = z.object({
  user_code: z.string().min(1),
  refresh_token: z.string().min(1),
})

export const DeviceApproveResponseSchema = z.object({
  ok: z.literal(true),
})

// GitHub repos & linking
export const GitHubRepoItemSchema = z.object({
  github_repo_id: z.number().int().positive(),
  full_name: z.string(),
  default_branch: z.string(),
  is_private: z.boolean(),
  installation_id: z.number().int().positive(),
})

export const GitHubReposResponseSchema = z.object({
  repos: z.array(GitHubRepoItemSchema),
})

export const LinkRepoRequestSchema = z
  .object({
    github_repo_id: z.number().int().positive().optional(),
    full_name: z.string().min(3).optional(),
  })
  .refine((d) => d.github_repo_id !== undefined || d.full_name !== undefined, {
    message: 'Either github_repo_id or full_name is required',
  })

export const RepoRowSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  github_repo_id: z.number().int(),
  full_name: z.string(),
  default_branch: z.string(),
  is_private: z.boolean(),
  installation_id: z.number().int().nullable(),
  mode: RepoModeSchema,
  paused: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
})

export const LinkRepoResponseSchema = z.object({
  repo: RepoRowSchema,
})

// Runs
export const TriggerRunRequestSchema = z.object({
  repo_id: z.string().uuid(),
  sha_from: z.string().min(7).max(64).optional(),
  sha_to: z.string().min(1).max(255).optional(),
  branch: z.string().min(1).max(255).optional(),
  platforms: z.array(PlatformSchema).optional(),
  trigger: z.literal('manual').default('manual'),
})

export const TriggerRunResponseSchema = z.object({
  run: z.object({
    id: z.string().uuid(),
    status: RunStatusSchema,
    repo_id: z.string().uuid(),
    sha_to: z.string(),
    created_at: z.string(),
  }),
})

// Drafts
export const DraftRowSchema = z.object({
  id: z.string().uuid(),
  run_id: z.string().uuid(),
  user_id: z.string().uuid(),
  repo_id: z.string().uuid(),
  platform: PlatformSchema,
  title: z.string().nullable(),
  original_content: z.string(),
  final_content: z.string(),
  is_suggestion: z.boolean(),
  status: DraftStatusSchema,
  parent_draft_id: z.string().uuid().nullable(),
  scheduled_at: z.string().nullable(),
  error: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
})

export const DraftResponseSchema = z.object({
  draft: DraftRowSchema,
})

export const RegenerateDraftRequestSchema = z.object({
  note: z.string().max(1000).optional(),
})

export const ComposeDraftRequestSchema = z.object({
  platform: PlatformSchema,
  text: z.string().min(1).max(20000),
  title: z.string().max(100).optional(),
  repo_id: z.string().uuid().optional(),
  polish: z.boolean().optional(),
})

// Media
export const MediaUploadUrlRequestSchema = z
  .object({
    mime_type: z.enum([...IMAGE_MIME_TYPES, ...VIDEO_MIME_TYPES]),
    bytes: z.number().int().positive(),
    draft_id: z.string().uuid().optional(),
    run_id: z.string().uuid().optional(),
    source: MediaSourceSchema.default('user'),
  })
  .superRefine((val, ctx) => {
    const isImage = (IMAGE_MIME_TYPES as readonly string[]).includes(val.mime_type)
    const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES
    if (val.bytes > maxBytes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['bytes'],
        message: `File size ${val.bytes} exceeds limit of ${maxBytes} bytes for ${val.mime_type}`,
      })
    }
  })

export const MediaUploadUrlResponseSchema = z.object({
  media_id: z.string().uuid(),
  storage_path: z.string(),
  upload_url: z.string().url(),
  token: z.string().optional(),
})

// Integrations
export const OAuthStartResponseSchema = z.object({
  url: z.string().url(),
})

export const PutIntegrationKeyRequestSchema = z.object({
  api_key: z.string().min(1).max(500),
})

export const IntegrationMetadataSchema = z.object({
  id: z.string().uuid(),
  platform: PlatformSchema,
  account_label: z.string().nullable(),
  status: IntegrationStatusSchema,
  created_at: z.string(),
  updated_at: z.string(),
})

export const PutIntegrationKeyResponseSchema = z.object({
  integration: IntegrationMetadataSchema,
})

// CLI latest
export const CliLatestResponseSchema = z.object({
  version: z.string(),
  downloads: z.record(z.string(), z.string()),
  checksums_url: z.string().optional(),
})
