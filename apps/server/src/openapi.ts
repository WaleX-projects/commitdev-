import {
  ApiErrorSchema,
  CliLatestResponseSchema,
  ComposeDraftRequestSchema,
  DeviceApproveRequestSchema,
  DeviceApproveResponseSchema,
  DevicePollRequestSchema,
  DevicePollResponseSchema,
  DeviceStartResponseSchema,
  DraftResponseSchema,
  GitHubReposResponseSchema,
  HealthResponseSchema,
  LinkRepoRequestSchema,
  LinkRepoResponseSchema,
  MediaUploadUrlRequestSchema,
  MediaUploadUrlResponseSchema,
  OAuthStartResponseSchema,
  PutIntegrationKeyRequestSchema,
  PutIntegrationKeyResponseSchema,
  RegenerateDraftRequestSchema,
  TriggerRunRequestSchema,
  TriggerRunResponseSchema,
} from '@commitdev/shared'
import { z } from 'zod'

function toSchema(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { target: 'openapi-3.0' }) as Record<string, unknown>
  delete json.$schema
  return json
}

const errorResponse = {
  description: 'Error response',
  content: {
    'application/json': {
      schema: toSchema(ApiErrorSchema),
    },
  },
}

const bearerSecurity = [{ bearerAuth: [] }]

export function buildOpenApiSpec(serverUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'CommitDev API',
      version: '0.1.0',
      description: 'CommitDev server HTTP API contract for the CLI and web application.',
    },
    servers: [{ url: serverUrl }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Supabase access token',
        },
      },
    },
    paths: {
      '/healthz': {
        get: {
          summary: 'Health check',
          responses: {
            '200': {
              description: 'Healthy',
              content: { 'application/json': { schema: toSchema(HealthResponseSchema) } },
            },
          },
        },
      },
      '/auth/device/start': {
        post: {
          summary: 'Start CLI device authorization flow',
          responses: {
            '200': {
              description: 'Device and user codes',
              content: { 'application/json': { schema: toSchema(DeviceStartResponseSchema) } },
            },
            '429': errorResponse,
          },
        },
      },
      '/auth/device/poll': {
        post: {
          summary: 'Poll CLI device authorization status',
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(DevicePollRequestSchema) } },
          },
          responses: {
            '200': {
              description: 'Poll status',
              content: { 'application/json': { schema: toSchema(DevicePollResponseSchema) } },
            },
            '400': errorResponse,
            '404': errorResponse,
          },
        },
      },
      '/auth/device/approve': {
        post: {
          summary: 'Approve a CLI device code from the web app',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(DeviceApproveRequestSchema) } },
          },
          responses: {
            '200': {
              description: 'Approved',
              content: { 'application/json': { schema: toSchema(DeviceApproveResponseSchema) } },
            },
            '400': errorResponse,
            '401': errorResponse,
            '404': errorResponse,
          },
        },
      },
      '/github/repos': {
        get: {
          summary: 'List GitHub repositories accessible to the user via the GitHub App',
          security: bearerSecurity,
          responses: {
            '200': {
              description: 'Accessible repositories',
              content: { 'application/json': { schema: toSchema(GitHubReposResponseSchema) } },
            },
            '401': errorResponse,
          },
        },
      },
      '/repos/link': {
        post: {
          summary: 'Link a GitHub repository to the authenticated user',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(LinkRepoRequestSchema) } },
          },
          responses: {
            '200': {
              description: 'Linked repository',
              content: { 'application/json': { schema: toSchema(LinkRepoResponseSchema) } },
            },
            '400': errorResponse,
            '401': errorResponse,
            '404': errorResponse,
          },
        },
      },
      '/runs/trigger': {
        post: {
          summary: 'Trigger a manual agent run for a commit range',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(TriggerRunRequestSchema) } },
          },
          responses: {
            '201': {
              description: 'Queued run',
              content: { 'application/json': { schema: toSchema(TriggerRunResponseSchema) } },
            },
            '400': errorResponse,
            '401': errorResponse,
            '404': errorResponse,
          },
        },
      },
      '/drafts/{id}/approve': {
        post: {
          summary: 'Approve a draft and enqueue or schedule publishing',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': {
              description: 'Updated draft',
              content: { 'application/json': { schema: toSchema(DraftResponseSchema) } },
            },
            '401': errorResponse,
            '404': errorResponse,
            '422': errorResponse,
          },
        },
      },
      '/drafts/{id}/regenerate': {
        post: {
          summary: 'Regenerate a draft with an optional user note',
          security: bearerSecurity,
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          requestBody: {
            required: false,
            content: { 'application/json': { schema: toSchema(RegenerateDraftRequestSchema) } },
          },
          responses: {
            '201': {
              description: 'New draft created',
              content: { 'application/json': { schema: toSchema(DraftResponseSchema) } },
            },
            '401': errorResponse,
            '404': errorResponse,
          },
        },
      },
      '/drafts/compose': {
        post: {
          summary: 'Compose a draft from user-supplied text (optionally polished by the agent)',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(ComposeDraftRequestSchema) } },
          },
          responses: {
            '201': {
              description: 'Created draft',
              content: { 'application/json': { schema: toSchema(DraftResponseSchema) } },
            },
            '400': errorResponse,
            '401': errorResponse,
          },
        },
      },
      '/media/upload-url': {
        post: {
          summary: 'Create a media record and signed Supabase Storage upload URL',
          security: bearerSecurity,
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(MediaUploadUrlRequestSchema) } },
          },
          responses: {
            '201': {
              description: 'Signed upload URL',
              content: { 'application/json': { schema: toSchema(MediaUploadUrlResponseSchema) } },
            },
            '400': errorResponse,
            '401': errorResponse,
          },
        },
      },
      '/integrations/{platform}/start': {
        get: {
          summary: 'Get OAuth authorization URL for LinkedIn, X, or Bluesky',
          security: bearerSecurity,
          parameters: [
            {
              name: 'platform',
              in: 'path',
              required: true,
              schema: { type: 'string', enum: ['linkedin', 'x', 'bluesky'] },
            },
            {
              name: 'handle',
              in: 'query',
              required: false,
              schema: { type: 'string' },
              description: 'Required for Bluesky OAuth account discovery.',
            },
          ],
          responses: {
            '200': {
              description: 'OAuth start URL',
              content: { 'application/json': { schema: toSchema(OAuthStartResponseSchema) } },
            },
            '400': errorResponse,
            '401': errorResponse,
          },
        },
      },
      '/integrations/{platform}/callback': {
        get: {
          summary: 'OAuth callback for LinkedIn, X, or Bluesky',
          parameters: [
            { name: 'platform', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'code', in: 'query', required: true, schema: { type: 'string' } },
            { name: 'state', in: 'query', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '302': { description: 'Redirect to web app integrations page' },
            '400': errorResponse,
          },
        },
      },
      '/integrations/bluesky': {
        delete: {
          summary: 'Revoke the connected Bluesky OAuth session',
          security: bearerSecurity,
          responses: {
            '200': { description: 'Bluesky disconnected' },
            '401': errorResponse,
            '404': errorResponse,
          },
        },
      },
      '/oauth/bluesky/client-metadata.json': {
        get: {
          summary: 'Public AT Protocol OAuth client metadata for Bluesky',
          responses: {
            '200': {
              description: 'OAuth client metadata document',
              content: { 'application/json': { schema: { type: 'object' } } },
            },
          },
        },
      },
      '/integrations/{platform}/key': {
        put: {
          summary: 'Validate and store an API key for Dev.to or Hashnode',
          security: bearerSecurity,
          parameters: [
            {
              name: 'platform',
              in: 'path',
              required: true,
              schema: { type: 'string', enum: ['devto', 'hashnode'] },
            },
          ],
          requestBody: {
            required: true,
            content: { 'application/json': { schema: toSchema(PutIntegrationKeyRequestSchema) } },
          },
          responses: {
            '200': {
              description: 'Connected integration metadata',
              content: {
                'application/json': { schema: toSchema(PutIntegrationKeyResponseSchema) },
              },
            },
            '400': errorResponse,
            '401': errorResponse,
            '422': errorResponse,
          },
        },
      },
      '/webhooks/github': {
        post: {
          summary: 'GitHub App webhook receiver',
          responses: {
            '200': { description: 'Accepted' },
            '401': errorResponse,
            '413': errorResponse,
          },
        },
      },
      '/cli/latest': {
        get: {
          summary: 'Get latest CLI release version and download URLs',
          responses: {
            '200': {
              description: 'CLI release info',
              content: { 'application/json': { schema: toSchema(CliLatestResponseSchema) } },
            },
          },
        },
      },
      '/openapi.json': {
        get: {
          summary: 'OpenAPI 3.1 specification',
          responses: {
            '200': { description: 'OpenAPI JSON document' },
          },
        },
      },
    },
  }
}
