export type RateLimitDecision = { allowed: boolean; remaining: number; retryAfterSeconds: number };

type Bucket = { startedAt: number; count: number };

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  constructor(private readonly options: { maxRequests: number; windowMs: number; maxKeys: number }) {}

  allow(key: string, now = Date.now()): RateLimitDecision {
    if (this.buckets.size >= this.options.maxKeys && !this.buckets.has(key)) this.evict(now);
    const bucket = this.buckets.get(key);
    if (!bucket || now - bucket.startedAt >= this.options.windowMs) {
      this.buckets.set(key, { startedAt: now, count: 1 });
      return { allowed: true, remaining: Math.max(0, this.options.maxRequests - 1), retryAfterSeconds: 0 };
    }
    if (bucket.count >= this.options.maxRequests) return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil((bucket.startedAt + this.options.windowMs - now) / 1000) };
    bucket.count += 1;
    return { allowed: true, remaining: this.options.maxRequests - bucket.count, retryAfterSeconds: 0 };
  }

  private evict(now: number): void {
    for (const [key, bucket] of this.buckets) if (now - bucket.startedAt >= this.options.windowMs) this.buckets.delete(key);
    if (this.buckets.size < this.options.maxKeys) return;
    let oldestKey: string | undefined;
    let oldestStartedAt = Number.POSITIVE_INFINITY;
    for (const [key, bucket] of this.buckets) {
      if (bucket.startedAt < oldestStartedAt) {
        oldestKey = key;
        oldestStartedAt = bucket.startedAt;
      }
    }
    if (oldestKey) this.buckets.delete(oldestKey);
  }
}
