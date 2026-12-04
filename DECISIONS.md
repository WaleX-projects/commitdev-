# Decisions & Integration Notes

- **Zod v4 JSON Schema for OpenAPI 3.1**: Used `zod` v4's built-in `z.toJSONSchema(..., { target: 'openapi-3.0' })` in `apps/server/src/openapi.ts` instead of adding `@hono/zod-openapi` so all route schemas stay single-sourced in `packages/shared`.
- **Bombshell CLI parser**: Used `@bomb.sh/args` (`parse`) combined with `@clack/prompts` for interactive flows, as `@bomb.sh/args` is the Bombshell organization's typed flag parser.
- **GitHub App installation discovery**: `/github/repos` lists installations via `GET /app/installations` filtered by the user's `profiles.github_login` and fetches repositories per installation; assumes the user's GitHub login matches the installation account login (for personal accounts).
- **Supabase `config.toml`**: Removed the legacy `[inbucket]` block because Supabase CLI 3.5.0 rejects it in favor of Mailpit / `local_smtp`.
- **Additional env variables**: Added optional `PORT`, `CLI_LATEST_VERSION`, and `CLI_DOWNLOAD_BASE_URL` to `.env.example` and `apps/server/src/env.ts` to support local port configuration and `/cli/latest` manifest serving.
- **Live external APIs not verified**: LinkedIn (`/rest/posts`, `/rest/images`), X (`/2/tweets`, `/1.1/media/upload.json`), Dev.to (`/api/articles`), Hashnode (`gql.hashnode.com` `publishPost`), GitHub App JWT/webhooks, and Anthropic live calls were implemented from official API specifications and tested via `PUBLISH_DRY_RUN=1` and deterministic fakes rather than live external credentials.
