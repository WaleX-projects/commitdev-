interface Bucket {
  tokens: number
  lastRefillMs: number
}

export class TokenBucketRateLimiter {
  private buckets = new Map<string, Bucket>()

  constructor(
    private readonly capacity: number,
    private readonly refillPerMs: number,
  ) {}

  allow(key: string, nowMs = Date.now()): boolean {
    let bucket = this.buckets.get(key)
    if (!bucket) {
      bucket = { tokens: this.capacity - 1, lastRefillMs: nowMs }
      this.buckets.set(key, bucket)
      return true
    }

    const elapsed = Math.max(0, nowMs - bucket.lastRefillMs)
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed * this.refillPerMs)
    bucket.lastRefillMs = nowMs

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1
      return true
    }
    return false
  }
}

export const deviceStartLimiter = new TokenBucketRateLimiter(10, 10 / 60_000)
export const userApiLimiter = new TokenBucketRateLimiter(60, 60 / 60_000)
