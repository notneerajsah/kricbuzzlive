export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

/**
 * Sliding-window rate limiter (default: 5 messages per 10 seconds per key).
 */
export class SlidingWindowRateLimiter {
  private readonly hits = new Map<string, number[]>();
  private cleanupTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {
    this.cleanupTimer = setInterval(() => this.cleanup(), Math.max(30_000, windowMs * 4));
    this.cleanupTimer.unref();
  }

  check(key: string, now: number = Date.now()): RateLimitResult {
    const cutoff = now - this.windowMs;
    const prev = (this.hits.get(key) || []).filter((t) => t > cutoff);

    if (prev.length >= this.maxRequests) {
      const oldest = prev[0];
      const retryAfterMs = Math.max(100, oldest + this.windowMs - now);
      this.hits.set(key, prev);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    prev.push(now);
    this.hits.set(key, prev);
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - prev.length),
      retryAfterMs: 0,
    };
  }

  reset(key?: string): void {
    if (key) this.hits.delete(key);
    else this.hits.clear();
  }

  private cleanup(): void {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, timestamps] of this.hits.entries()) {
      const active = timestamps.filter((t) => t > cutoff);
      if (active.length === 0) this.hits.delete(key);
      else this.hits.set(key, active);
    }
  }

  dispose(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }
}
