
import type { Platform } from '@commitdev/shared'
import { ExternalLink } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { PlatformBadge } from '../components/PlatformBadge.tsx'
import { EmptyState, ErrorState, PageHeader, SkeletonRows } from '../components/Shared.tsx'
import { useAuth } from '../lib/auth.tsx'
import { getErrorMessage } from '../lib/errors.ts'
import { supabase } from '../lib/supabase.ts'

interface PostRow {
  id: string
  platform: Platform
  url: string | null
  published_at: string
  drafts: { title: string | null; final_content: string } | null
}

function normalizePostUrl(url: string | null, platform: Platform): string | null {
  if (!url) return null

  if (platform !== 'bluesky') return url

  try {
    const parsedUrl = new URL(url)

    // Decode encoded characters in the Bluesky profile path.
    parsedUrl.pathname = parsedUrl.pathname
      .split('/')
      .map((segment) => {
        try {
          return decodeURIComponent(segment)
        } catch {
          return segment
        }
      })
      .join('/')

    return parsedUrl.toString()
  } catch {
    return url
  }
}

export function PostsPage() {
  const { user } = useAuth()
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [platformFilter, setPlatformFilter] = useState<'all' | Platform>('all')

  const loadPosts = useCallback(async () => {
    if (!user) {
      setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    try {
      const { data, error: queryError } = await supabase
        .from('posts')
        .select('id, platform, url, published_at, drafts(title, final_content)')
        .eq('user_id', user.id)
        .order('published_at', { ascending: false })
        .limit(50)

      if (queryError) throw queryError

      setPosts((data ?? []) as unknown as PostRow[])
    } catch (error) {
      setError(getErrorMessage(error, 'Could not load published posts.'))
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void loadPosts()
  }, [loadPosts])

  const filteredPosts = posts.filter(
    (post) => platformFilter === 'all' || post.platform === platformFilter,
  )

  return (
    <div className="page-shell-wide space-y-6">
      <PageHeader
        title="Published Posts"
        subtitle="History of posts published through CommitDev."
      />

      <fieldset className="flex gap-2 overflow-x-auto pb-1">
        <legend className="sr-only">Platform filter</legend>

        {(['all', 'linkedin', 'x', 'devto', 'hashnode', 'bluesky'] as const).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setPlatformFilter(p)}
            className={`h-11 shrink-0 rounded-full border px-3 text-sm ${
              platformFilter === p
                ? 'border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_10%,transparent)] text-[var(--accent)]'
                : 'border-[var(--border)] text-[var(--muted-foreground)]'
            }`}
          >
            {p === 'all'
              ? 'All'
              : p === 'devto'
                ? 'Dev.to'
                : p === 'x'
                  ? 'X'
                  : p === 'linkedin'
                    ? 'LinkedIn'
                    : p === 'bluesky'
                      ? 'Bluesky'
                      : 'Hashnode'}
          </button>
        ))}
      </fieldset>

      {loading && <SkeletonRows count={4} />}

      {!loading && error && (
        <ErrorState message={error} retry={() => void loadPosts()} />
      )}

      {!loading && !error && filteredPosts.length === 0 && (
        <EmptyState
          icon={<ExternalLink className="h-5 w-5" />}
          title="Nothing published yet"
          description="Approved drafts will appear here after they publish."
        />
      )}

      <div className="space-y-3">
        {filteredPosts.map((post) => {
          const postUrl = normalizePostUrl(post.url, post.platform)

          return (
            <div
              key={post.id}
              className="space-y-2 rounded-xl border border-zinc-800 bg-[#111114] p-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <PlatformBadge platform={post.platform} />
                  <span className="text-xs text-zinc-500">
                    {new Date(post.published_at).toLocaleString()}
                  </span>
                </div>

                {postUrl && (
                  <a
                    href={postUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
                  >
                    <span>
                      View on{' '}
                      {post.platform === 'devto'
                        ? 'Dev.to'
                        : post.platform === 'x'
                          ? 'X'
                          : post.platform === 'linkedin'
                            ? 'LinkedIn'
                            : post.platform === 'bluesky'
                              ? 'Bluesky'
                              : 'Hashnode'}
                    </span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              {post.drafts?.title && (
                <div className="text-sm font-medium text-zinc-100">
                  {post.drafts.title}
                </div>
              )}

              <p
                className={`whitespace-pre-wrap text-sm leading-6 text-[var(--foreground)] ${
                  expanded[post.id] ? '' : 'line-clamp-5'
                }`}
              >
                {post.drafts?.final_content}
              </p>

              <button
                type="button"
                onClick={() =>
                  setExpanded((previous) => ({
                    ...previous,
                    [post.id]: !previous[post.id],
                  }))
                }
                className="h-11 text-xs text-[var(--accent)]"
              >
                {expanded[post.id] ? 'Show less' : 'Show more'}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
