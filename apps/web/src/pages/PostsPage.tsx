import type { Platform } from '@commitdev/shared'
import { ExternalLink } from 'lucide-react'
import { useEffect, useState } from 'react'
import { PlatformBadge } from '../components/PlatformBadge.tsx'
import { useAuth } from '../lib/auth.tsx'
import { supabase } from '../lib/supabase.ts'

interface PostRow {
  id: string
  platform: Platform
  url: string | null
  published_at: string
  drafts: { title: string | null; final_content: string } | null
}

export function PostsPage() {
  const { user } = useAuth()
  const [posts, setPosts] = useState<PostRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!user) return
    void supabase
      .from('posts')
      .select('id, platform, url, published_at, drafts(title, final_content)')
      .eq('user_id', user.id)
      .order('published_at', { ascending: false })
      .limit(50)
      .then(({ data }) => {
        setPosts((data ?? []) as unknown as PostRow[])
        setLoading(false)
      })
  }, [user])

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Published Posts</h1>
        <p className="text-sm text-zinc-400">History of posts published through CommitDev.</p>
      </div>

      {!loading && posts.length === 0 && (
        <div className="rounded-xl border border-zinc-800 bg-[#111114] p-10 text-center text-sm text-zinc-400">
          No published posts yet.
        </div>
      )}

      <div className="space-y-3">
        {posts.map((post) => (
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
              {post.url && (
                <a
                  href={post.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:text-emerald-300"
                >
                  <span className="font-mono">{post.url.slice(0, 48)}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {post.drafts?.title && (
              <div className="text-sm font-medium text-zinc-100">{post.drafts.title}</div>
            )}
            <p className="whitespace-pre-wrap text-sm text-zinc-300">
              {post.drafts?.final_content}
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}
