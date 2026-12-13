import type { OAuthClientMetadataInput } from '@atproto/oauth-client-node'
import {
  NodeOAuthClient,
  type NodeSavedSession,
  type NodeSavedState,
} from '@atproto/oauth-client-node'
import { decryptSecret, encryptSecret } from './crypto.ts'
import { getServiceSupabase } from './db.ts'
import { getEnv } from './env.ts'

const OAUTH_SCOPE = 'atproto transition:generic'
const STATE_TTL_MS = 60 * 60 * 1000

let oauthClient: NodeOAuthClient | null = null

export function buildBlueskyClientMetadata(
  serverPublicUrl: string,
  production: boolean,
): OAuthClientMetadataInput {
  const serverUrl = serverPublicUrl.replace(/\/$/, '')
  const local = !production
  const clientId = local ? 'http://localhost' : `${serverUrl}/oauth/bluesky/client-metadata.json`
  const redirectUri = `${serverUrl}/integrations/bluesky/callback`

  return {
    client_id: clientId,
    client_name: 'CommitDev',
    client_uri: local ? 'http://localhost' : serverUrl,
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    scope: OAUTH_SCOPE,
    application_type: 'web',
    token_endpoint_auth_method: 'none',
    dpop_bound_access_tokens: true,
  }
}

export function getBlueskyClientMetadata(): OAuthClientMetadataInput {
  const env = getEnv()
  return buildBlueskyClientMetadata(env.SERVER_PUBLIC_URL, env.NODE_ENV === 'production')
}

export function getBlueskyOAuthClient(): NodeOAuthClient {
  if (oauthClient) return oauthClient

  const env = getEnv()
  const db = getServiceSupabase()
  const metadata = buildBlueskyClientMetadata(env.SERVER_PUBLIC_URL, env.NODE_ENV === 'production')

  oauthClient = new NodeOAuthClient({
    clientMetadata: metadata,
    allowHttp: env.NODE_ENV !== 'production',
    stateStore: {
      async set(key: string, value: NodeSavedState) {
        const { error } = await db.from('bluesky_oauth_states').upsert(
          {
            state_key: key,
            state_encrypted: encryptSecret(JSON.stringify(value), env.CREDENTIALS_ENCRYPTION_KEY),
            expires_at: new Date(Date.now() + STATE_TTL_MS).toISOString(),
          },
          { onConflict: 'state_key' },
        )
        if (error) throw new Error(`Could not persist Bluesky OAuth state: ${error.message}`)
      },
      async get(key: string) {
        const { data, error } = await db
          .from('bluesky_oauth_states')
          .select('state_encrypted, expires_at')
          .eq('state_key', key)
          .maybeSingle()
        if (error) throw new Error(`Could not read Bluesky OAuth state: ${error.message}`)
        if (!data) return undefined

        if (Date.parse(data.expires_at as string) <= Date.now()) {
          await this.del(key)
          return undefined
        }

        return JSON.parse(
          decryptSecret(data.state_encrypted as string, env.CREDENTIALS_ENCRYPTION_KEY),
        ) as NodeSavedState
      },
      async del(key: string) {
        const { error } = await db.from('bluesky_oauth_states').delete().eq('state_key', key)
        if (error) throw new Error(`Could not delete Bluesky OAuth state: ${error.message}`)
      },
    },
    sessionStore: {
      async set(did: string, session: NodeSavedSession) {
        const { error } = await db.from('bluesky_oauth_sessions').upsert(
          {
            did,
            session_encrypted: encryptSecret(
              JSON.stringify(session),
              env.CREDENTIALS_ENCRYPTION_KEY,
            ),
          },
          { onConflict: 'did' },
        )
        if (error) throw new Error(`Could not persist Bluesky OAuth session: ${error.message}`)
      },
      async get(did: string) {
        const { data, error } = await db
          .from('bluesky_oauth_sessions')
          .select('session_encrypted')
          .eq('did', did)
          .maybeSingle()
        if (error) throw new Error(`Could not read Bluesky OAuth session: ${error.message}`)
        if (!data) return undefined

        return JSON.parse(
          decryptSecret(data.session_encrypted as string, env.CREDENTIALS_ENCRYPTION_KEY),
        ) as NodeSavedSession
      },
      async del(did: string) {
        const { error } = await db.from('bluesky_oauth_sessions').delete().eq('did', did)
        if (error) throw new Error(`Could not delete Bluesky OAuth session: ${error.message}`)
      },
    },
  })

  return oauthClient
}

export async function linkBlueskyOAuthSession(did: string, userId: string): Promise<void> {
  const { data, error } = await getServiceSupabase()
    .from('bluesky_oauth_sessions')
    .update({ user_id: userId })
    .eq('did', did)
    .select('did')
    .maybeSingle()

  if (error) throw new Error(`Could not link Bluesky OAuth session: ${error.message}`)
  if (!data) throw new Error('Bluesky OAuth session was not saved during authorization')
}
