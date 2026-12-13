# CommitDev

Turn Git coding activity into engaging developer social posts for LinkedIn, X, Bluesky, Dev.to, and Hashnode.

## Repository Structure

- `packages/shared` — Zod schemas, tag parser (`parseCommitTags`), constants, and generated Supabase `db.types.ts`
- `apps/server` — Hono HTTP API, background worker, GitHub App client, Anthropic agent loop, safety gates, and platform publishers
- `apps/cli` — `cdv` (`commitdev`) CLI built with Bombshell (`@bomb.sh/args`, `@clack/prompts`)
- `supabase/` — SQL migrations, RLS policies, realtime/storage/RPC setup, and RLS tests

## Local Setup

1. **Install dependencies**:

   ```sh
   bun install
   ```
2. **Start local Supabase**:

   ```sh
   bunx supabase start
   ```
3. **Configure environment**:
   Copy the repository-root `.env.example` to `.env` and fill in the required values. The server, CLI, and web app read this shared file. `SUPABASE_SERVICE_ROLE_KEY` is server-only; the web app receives only the URL and anon key. Generate `CREDENTIALS_ENCRYPTION_KEY` with `openssl rand -base64 32`, and set `PUBLISH_DRY_RUN=1` for local development.
4. **Run the server**:

   ```sh
   bun run --filter @commitdev/server dev
   ```

   Local development uses Bun. Production Docker deployments run the server on Node.js 22, as required by the AT Protocol OAuth client’s SSRF-safe fetch implementation. Docker Compose builds this production image:

   ```sh
   docker compose up --build
   ```

## GitHub App & OAuth Setup

- **GitHub App**: Create a GitHub App with **Read-only** permissions for `Contents`, `Metadata`, `Pull requests`, and `Commit statuses`. Subscribe to `push` and `installation` webhook events pointing to `${SERVER_PUBLIC_URL}/webhooks/github` with `GITHUB_WEBHOOK_SECRET`. Set `GITHUB_APP_ID` and newline-escaped `GITHUB_APP_PRIVATE_KEY`.
- **LinkedIn OAuth**: Enable `openid`, `profile`, and `w_member_social` scopes. Callback URL: `${SERVER_PUBLIC_URL}/integrations/linkedin/callback`.
- **X OAuth 2.0 (PKCE)**: Enable `tweet.read`, `tweet.write`, `users.read`, `offline.access`. Callback URL: `${SERVER_PUBLIC_URL}/integrations/x/callback`.
- **Bluesky OAuth**: AT Protocol OAuth metadata is served from `${SERVER_PUBLIC_URL}/oauth/bluesky/client-metadata.json`; the redirect URI is `${SERVER_PUBLIC_URL}/integrations/bluesky/callback`. Users provide their Bluesky handle when connecting.
- **Dev.to / Hashnode**: Users supply their API keys via `cdv connect devto|hashnode` or `PUT /integrations/:platform/key`.

In production, set `SERVER_PUBLIC_URL` to the public API origin and `WEB_PUBLIC_URL` to the public web-app origin. The Fly deployment pins `SERVER_PUBLIC_URL` to its public hostname in `fly.toml`; remove any Fly secret override for that variable and redeploy if it points elsewhere. Register the LinkedIn callback URL exactly as `${SERVER_PUBLIC_URL}/integrations/linkedin/callback` in the LinkedIn app settings. The server rejects localhost values for either URL in production; localhost URLs in `.env.example` are for local development only.

## CLI Usage & Release

For a source checkout, install the CLI globally with Bun:

```sh
bun install
cd apps/cli
bun link --global
```

This links the checkout, so keep it in place. To remove the Bun global link, run `bun unlink --global` from `apps/cli`.

Install the latest standalone CLI:

**macOS / Linux**

```sh
curl -fsSL https://raw.githubusercontent.com/WaleX-projects/commitdev-/main/scripts/install.sh | sh
```

**Windows (PowerShell)**

```powershell
irm https://raw.githubusercontent.com/WaleX-projects/commitdev-/main/scripts/install.ps1 | iex
```

Run locally:

```sh
bun run --filter @commitdev/cli dev -- --help
```

For normal commands, the CLI fetches the current Supabase URL and public anon key from `GET /get-config` on the server, so server-side changes take effect without reinstalling the CLI. The server URL is the bootstrap address (`SERVER_PUBLIC_URL` in the environment or `serverUrl` in the local config, falling back to the production server). Both `cdv config init` and `cdv config repair` fetch the latest settings from the server and save them locally. If `config.json` is malformed, the broken file is preserved as a timestamped backup before it is recreated. On Linux and macOS, the file is stored at `~/.config/commitdev/config.json`; on Windows, it is stored under `%APPDATA%\commitdev\config.json`. For a malformed session file, run `cdv logout` and then `cdv login`. `cdv uninstall` removes the Git hook and the entire local config directory (including the session and repair backups); run `cdv config init` to recreate it. It does not remove the CLI executable; use `bun unlink --global` for a Bun-linked install.

Build standalone executables for all four targets (`linux-x64`, `darwin-arm64`, `darwin-x64`, `windows-x64`) by pushing a `cli-v*` tag (handled by `.github/workflows/release-cli.yml`), which publishes binaries, `SHA256SUMS`, and `cli-version.json`. Source builds read their version from `apps/cli/package.json`; release binaries embed the version from their `cli-v*` tag.

## Web app contract

The web UI is built separately against Supabase and the server API (`GET /openapi.json` for full OpenAPI 3.1 schema, `@commitdev/shared` for Zod schemas and `Database` types):

- **Direct Supabase access (`@supabase/supabase-js`)**: Reads/writes `profiles`, `repos`, `agent_runs`, `agent_run_events`, `agent_questions`, `drafts` (edits `final_content`, `title`, `scheduled_at`, or sets `status='rejected'`), `media`, `posts`, `style_profile`, and `integrations` metadata (never `credentials_encrypted`). Subscribes to Realtime on `agent_runs`, `agent_run_events`, `agent_questions`, `drafts`, and `posts`.
- **Server API calls**: Device approval (`POST /auth/device/approve`), repo listing/linking (`GET /github/repos`, `POST /repos/link`), manual runs (`POST /runs/trigger`), draft approval/regeneration/compose (`POST /drafts/:id/approve`, `POST /drafts/:id/regenerate`, `POST /drafts/compose`), media upload URLs (`POST /media/upload-url`), and integration OAuth/keys (`GET /integrations/:platform/start`, `PUT /integrations/:platform/key`).
- **Required web pages at `WEB_PUBLIC_URL`**:
  - `/device` — Authenticates the user (if needed), accepts the 8-character `user_code` (optionally pre-filled via `?code=`), and calls `POST /auth/device/approve` with the user's Supabase access token and current `refresh_token`.
  - `/integrations` — Platform connection settings page; handles `?connected=<platform>` redirect after LinkedIn/X OAuth callback.
  - `/download` — CLI installation instructions (`scripts/install.sh` / `scripts/install.ps1`) and links from `GET /cli/latest`.
