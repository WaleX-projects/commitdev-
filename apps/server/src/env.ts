import fs from 'node:fs'
import path from 'node:path'
import dotenv from 'dotenv'
import { z } from 'zod'

function findRootEnvFile(startDir: string): string | undefined {
  let current = path.resolve(startDir)

  while (true) {
    const candidate = path.join(current, '.env')
    if (fs.existsSync(candidate)) {
      return candidate
    }

    const parent = path.dirname(current)
    if (parent === current) {
      return undefined
    }
    current = parent
  }
}

function hydrateProcessEnvFromRoot(): void {
  const startDir = typeof import.meta.dirname === 'string' ? import.meta.dirname : process.cwd()
  const rootEnvPath = findRootEnvFile(startDir)

  if (rootEnvPath) {
    dotenv.config({ path: rootEnvPath, override: false })
  }
}

hydrateProcessEnvFromRoot()

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(8787),
    SUPABASE_URL: z.string().url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    GITHUB_APP_ID: z.string().default(''),
    GITHUB_APP_PRIVATE_KEY: z.string().default(''),
    GITHUB_WEBHOOK_SECRET: z.string().default(''),
    AWS_REGION: z.string().min(1).default('us-east-1'),
    AWS_ACCESS_KEY_ID: z.string().default(''),
    AWS_SECRET_ACCESS_KEY: z.string().default(''),
    //ANTHROPIC_API_KEY: z.string().default(''),
    AGENT_MODEL: z.string().min(1).default('global.moonshotai.kimi-k3'),
    SERVER_PUBLIC_URL: z.string().url().default('https://server-silent-sun-1695.fly.dev'),
    WEB_PUBLIC_URL: z.string().url().default('http://localhost:5173'),
    CREDENTIALS_ENCRYPTION_KEY: z.string().min(1),
    WORKER_CONCURRENCY: z.coerce.number().int().positive().max(20).default(2),
    PUBLISH_DRY_RUN: z.enum(['0', '1']).default('0'),
    CLI_LATEST_VERSION: z.string().default('0.1.0'),
    CLI_DOWNLOAD_URL: z.string().default(''),
    LINKEDIN_CLIENT_ID: z.string().default(''),
    LINKEDIN_CLIENT_SECRET: z.string().default(''),
    X_CLIENT_ID: z.string().default(''),
    X_CLIENT_SECRET: z.string().default(''),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV !== 'production') return

    for (const key of ['SERVER_PUBLIC_URL', 'WEB_PUBLIC_URL'] as const) {
      const hostname = new URL(env[key]).hostname
      if (
        hostname === 'localhost' ||
        hostname.endsWith('.localhost') ||
        hostname === '127.0.0.1' ||
        hostname === '[::1]'
      ) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'must use a public URL in production; localhost URLs are only for development',
        })
      }
    }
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
