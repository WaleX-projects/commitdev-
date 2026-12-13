import { createSign } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { getEnv } from '../env.ts'

export class GitHubAccessError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message)
    this.name = 'GitHubAccessError'
  }
}

export interface GitHubRepoSummary {
  github_repo_id: number
  full_name: string
  default_branch: string
  is_private: boolean
  installation_id: number
}

export interface GitHubCommitItem {
  sha: string
  author: string
  date: string
  message: string
}

export interface GitHubCompareResult {
  base_commit: string
  merge_base_commit: string
  commits: GitHubCommitItem[]
  files: Array<{
    filename: string
    status: string
    patch?: string
    changes: number
  }>
}

export interface GitHubPullRequestSummary {
  number: number
  title: string
  body: string
  labels: string[]
  url: string
  comments: Array<{ author: string; body: string }>
}

interface CachedToken {
  token: string
  expiresAtMs: number
}

const GITHUB_API = 'https://api.github.com'

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url')
}

export class GitHubClient {
  private tokenCache = new Map<number, CachedToken>()

  constructor(
    private readonly appId = getEnv().GITHUB_APP_ID,
    private readonly privateKeyPem = getEnv().GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n'),
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private createAppJwt(): string {
    if (!this.appId || !this.privateKeyPem) {
      throw new GitHubAccessError('GitHub App credentials are not configured', 500)
    }
    const now = Math.floor(Date.now() / 1000)
    const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
    const payload = base64Url(
      JSON.stringify({
        iat: now - 60,
        exp: now + 9 * 60,
        iss: this.appId,
      }),
    )
    const signingInput = `${header}.${payload}`
    const signer = createSign('RSA-SHA256')
    signer.update(signingInput)
    const signature = signer.sign(this.privateKeyPem).toString('base64url')
    return `${signingInput}.${signature}`
  }

  private async request<T>(
    url: string,
    token: string,
    accept = 'application/vnd.github+json',
  ): Promise<{ data: T; headers: Headers }> {
    let attempts = 0
    while (true) {
      attempts += 1
      const res = await this.fetchImpl(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: accept,
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'CommitDev-App',
        },
      })

      if ((res.status === 403 || res.status === 429) && attempts <= 3) {
        const retryAfter = res.headers.get('retry-after')
        if (retryAfter) {
          const waitSec = Math.min(Number(retryAfter) || 2, 30)
          await sleep(waitSec * 1000)
          continue
        }
      }

      if (res.status === 404) {
        throw new GitHubAccessError(
          `GitHub resource not found or repository access was revoked (${url})`,
          404,
        )
      }

      if (!res.ok) {
        const text = await res.text().catch(() => '')
        throw new GitHubAccessError(
          `GitHub API error ${res.status}: ${text.slice(0, 300)}`,
          res.status,
        )
      }

      const data = (accept.includes('raw') ? await res.text() : await res.json()) as T
      return { data, headers: res.headers }
    }
  }

  private async getInstallationToken(installationId: number): Promise<string> {
    const cached = this.tokenCache.get(installationId)
    if (cached && cached.expiresAtMs - 60_000 > Date.now()) {
      return cached.token
    }

    const jwt = this.createAppJwt()
    const res = await this.fetchImpl(
      `${GITHUB_API}/app/installations/${installationId}/access_tokens`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'CommitDev-App',
        },
      },
    )

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new GitHubAccessError(
        `Failed to obtain GitHub installation token (${res.status}): ${text.slice(0, 200)}`,
        res.status,
      )
    }

    const body = (await res.json()) as { token: string; expires_at: string }
    this.tokenCache.set(installationId, {
      token: body.token,
      expiresAtMs: Date.parse(body.expires_at),
    })
    return body.token
  }

  private parseNextLink(linkHeader: string | null): string | null {
    if (!linkHeader) return null
    for (const part of linkHeader.split(',')) {
      const match = part.match(/<([^>]+)>;\s*rel="next"/)
      if (match?.[1]) return match[1]
    }
    return null
  }

  async listInstallationRepos(installationId: number): Promise<GitHubRepoSummary[]> {
    const token = await this.getInstallationToken(installationId)
    const repos: GitHubRepoSummary[] = []
    let url: string | null = `${GITHUB_API}/installation/repositories?per_page=100`

    while (url) {
      const { data, headers } = await this.request<{
        repositories: Array<{
          id: number
          full_name: string
          default_branch: string
          private: boolean
        }>
      }>(url, token)

      for (const r of data.repositories) {
        repos.push({
          github_repo_id: r.id,
          full_name: r.full_name,
          default_branch: r.default_branch,
          is_private: r.private,
          installation_id: installationId,
        })
      }
      url = this.parseNextLink(headers.get('link'))
    }

    return repos
  }

  async listAppInstallationsForAccount(githubLogin: string): Promise<number[]> {
    const jwt = this.createAppJwt()
    const ids: number[] = []
    let url: string | null = `${GITHUB_API}/app/installations?per_page=100`
    const target = githubLogin.toLowerCase()

    while (url) {
      const { data, headers } = await this.request<
        Array<{ id: number; account?: { login?: string } | null }>
      >(url, jwt)

      for (const inst of data) {
        if (inst.account?.login?.toLowerCase() === target) {
          ids.push(inst.id)
        }
      }
      url = this.parseNextLink(headers.get('link'))
    }
    return ids
  }

  async getCompare(
    installationId: number,
    fullName: string,
    base: string,
    head: string,
  ): Promise<GitHubCompareResult> {
    const token = await this.getInstallationToken(installationId)
    const { data } = await this.request<{
      base_commit: { sha: string }
      merge_base_commit: { sha: string }
      commits: Array<{
        sha: string
        commit: {
          message: string
          author: { name?: string; date?: string } | null
        }
      }>
      files?: Array<{
        filename: string
        status: string
        patch?: string
        changes: number
      }>
    }>(
      `${GITHUB_API}/repos/${fullName}/compare/${encodeURIComponent(base)}...${encodeURIComponent(head)}`,
      token,
    )

    return {
      base_commit: data.base_commit.sha,
      merge_base_commit: data.merge_base_commit.sha,
      commits: data.commits.map((c) => ({
        sha: c.sha,
        author: c.commit.author?.name ?? 'unknown',
        date: c.commit.author?.date ?? '',
        message: c.commit.message,
      })),
      files: data.files ?? [],
    }
  }

  async getCommitsInRange(
    installationId: number,
    fullName: string,
    shaFrom: string | null,
    shaTo: string,
    defaultBranch = 'main',
    maxCommits = 50,
  ): Promise<GitHubCommitItem[]> {
    if (shaFrom && !/^0+$/.test(shaFrom)) {
      const cmp = await this.getCompare(installationId, fullName, shaFrom, shaTo)
      return cmp.commits.slice(0, maxCommits)
    }

    const cmp = await this.getCompare(installationId, fullName, defaultBranch, shaTo)
    if (cmp.commits.length > 0) {
      return cmp.commits.slice(0, maxCommits)
    }

    const token = await this.getInstallationToken(installationId)
    const { data } = await this.request<{
      sha: string
      commit: { message: string; author: { name?: string; date?: string } | null }
    }>(`${GITHUB_API}/repos/${fullName}/commits/${encodeURIComponent(shaTo)}`, token)

    return [
      {
        sha: data.sha,
        author: data.commit.author?.name ?? 'unknown',
        date: data.commit.author?.date ?? '',
        message: data.commit.message,
      },
    ]
  }

  async getCommitSha(installationId: number, fullName: string, ref: string): Promise<string> {
    const token = await this.getInstallationToken(installationId)
    const { data } = await this.request<{ sha: string }>(
      `${GITHUB_API}/repos/${fullName}/commits/${encodeURIComponent(ref)}`,
      token,
    )
    return data.sha
  }

  async getFile(
    installationId: number,
    fullName: string,
    path: string,
    ref?: string,
  ): Promise<string> {
    const token = await this.getInstallationToken(installationId)
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : ''
    const cleanPath = path.replace(/^\/+/, '')
    const { data } = await this.request<string>(
      `${GITHUB_API}/repos/${fullName}/contents/${cleanPath}${query}`,
      token,
      'application/vnd.github.raw+json',
    )
    return data
  }

  async getReadme(installationId: number, fullName: string, ref?: string): Promise<string> {
    const token = await this.getInstallationToken(installationId)
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : ''
    const { data } = await this.request<string>(
      `${GITHUB_API}/repos/${fullName}/readme${query}`,
      token,
      'application/vnd.github.raw+json',
    )
    return data
  }

  async listPullRequestsForCommit(
    installationId: number,
    fullName: string,
    sha: string,
  ): Promise<GitHubPullRequestSummary[]> {
    const token = await this.getInstallationToken(installationId)
    const { data: prs } = await this.request<
      Array<{
        number: number
        title: string
        body: string | null
        html_url: string
        labels: Array<{ name: string }>
      }>
    >(`${GITHUB_API}/repos/${fullName}/commits/${encodeURIComponent(sha)}/pulls`, token)

    const results: GitHubPullRequestSummary[] = []
    for (const pr of prs.slice(0, 5)) {
      let comments: Array<{ author: string; body: string }> = []
      try {
        const { data: issueComments } = await this.request<
          Array<{ user: { login?: string } | null; body: string }>
        >(`${GITHUB_API}/repos/${fullName}/issues/${pr.number}/comments?per_page=5`, token)
        comments = issueComments.slice(0, 5).map((c) => ({
          author: c.user?.login ?? 'unknown',
          body: c.body.slice(0, 500),
        }))
      } catch {
        comments = []
      }

      results.push({
        number: pr.number,
        title: pr.title,
        body: (pr.body ?? '').slice(0, 1500),
        labels: pr.labels.map((l) => l.name),
        url: pr.html_url,
        comments,
      })
    }

    return results
  }
}
