import type { RedisCommandClient } from './pubsub.js';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}

/**
 * In-memory sliding-window rate limiter (default: 5 messages per 10 seconds per key).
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

/**
 * Cluster-safe sliding-window rate limiter.
 * Uses Redis sorted sets when REDIS_URL is connected so limits apply globally across
 * all WS/API replicas (15k-100k scale), and seamlessly falls back to in-memory locally.
 */
export class HybridRateLimiter {
  private readonly local: SlidingWindowRateLimiter;
  private seq = 0;

  constructor(
    private readonly prefix: string,
    private readonly maxRequests: number,
    private readonly windowMs: number,
    private readonly getRedis: () => RedisCommandClient | null
  ) {
    this.local = new SlidingWindowRateLimiter(maxRequests, windowMs);
  }

  async check(key: string): Promise<RateLimitResult> {
    const redis = this.getRedis();
    if (!redis) {
      return this.local.check(key);
    }

    const now = Date.now();
    const cutoff = now - this.windowMs;
    const redisKey = `krikbuzz:rl:${this.prefix}:${key}`;
    this.seq = (this.seq + 1) & 0xffffff;
    const member = `${now}-${this.seq}`;

    try {
      await redis.zRemRangeByScore(redisKey, 0, cutoff);
      const count = await redis.zCard(redisKey);
      if (count >= this.maxRequests) {
        return {
          allowed: false,
          remaining: 0,
          retryAfterMs: Math.min(this.windowMs, 2000),
        };
      }
      await redis.zAdd(redisKey, { score: now, value: member });
      await redis.pExpire(redisKey, this.windowMs + 1000);
      return {
        allowed: true,
        remaining: Math.max(0, this.maxRequests - count - 1),
        retryAfterMs: 0,
      };
    } catch {
      return this.local.check(key);
    }
  }

  dispose(): void {
    this.local.dispose();
  }
}
