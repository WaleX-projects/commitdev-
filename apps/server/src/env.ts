import { z } from 'zod'

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(8787),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  GITHUB_APP_ID: z.string().default(''),
  GITHUB_APP_PRIVATE_KEY: z.string().default(''),
  GITHUB_WEBHOOK_SECRET: z.string().default(''),
  ANTHROPIC_API_KEY: z.string().default(''),
  AGENT_MODEL: z.string().min(1).default('claude-sonnet-5-5'),
  SERVER_PUBLIC_URL: z.string().url().default('http://127.0.0.1:8787'),
  WEB_PUBLIC_URL: z.string().url().default('http://localhost:5173'),
  CREDENTIALS_ENCRYPTION_KEY: z.string().min(1),
  WORKER_CONCURRENCY: z.coerce.number().int().positive().max(20).default(2),
  PUBLISH_DRY_RUN: z.enum(['0', '1']).default('0'),
  CLI_LATEST_VERSION: z.string().default('0.1.0'),
  CLI_DOWNLOAD_BASE_URL: z.string().default(''),
  LINKEDIN_CLIENT_ID: z.string().default(''),
  LINKEDIN_CLIENT_SECRET: z.string().default(''),
  X_CLIENT_ID: z.string().default(''),
  X_CLIENT_SECRET: z.string().default(''),
})

export type Env = z.infer<typeof EnvSchema>

let cachedEnv: Env | null = null

export function loadEnv(raw: Record<string, string | undefined> = process.env): Env {
  const parsed = EnvSchema.safeParse(raw)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      .join('\n')
    throw new Error(`Invalid environment configuration:\n${issues}`)
  }

  const keyBytes = Buffer.from(parsed.data.CREDENTIALS_ENCRYPTION_KEY, 'base64')
  if (keyBytes.length !== 32) {
    throw new Error(
      `CREDENTIALS_ENCRYPTION_KEY must decode to 32 bytes (got ${keyBytes.length} bytes)`,
    )
  }

  cachedEnv = parsed.data
  return cachedEnv
}

export function getEnv(): Env {
  if (!cachedEnv) {
    return loadEnv()
  }
  return cachedEnv
}
