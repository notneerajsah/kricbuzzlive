import { EventEmitter } from 'node:events';
import { config } from './config.js';

export type PubSubMessage = Record<string, unknown> & {
  type: string;
  matchId: string;
  _origin?: string;
};

export interface RedisCommandClient {
  publish: (ch: string, msg: string) => Promise<unknown>;
  set: (key: string, val: string, opts?: { EX?: number }) => Promise<unknown>;
  keys: (pattern: string) => Promise<string[]>;
  zRemRangeByScore: (key: string, min: number, max: number) => Promise<number>;
  zAdd: (key: string, member: { score: number; value: string }) => Promise<number>;
  zCard: (key: string) => Promise<number>;
  pExpire: (key: string, ms: number) => Promise<unknown>;
  quit: () => Promise<unknown>;
}

/**
 * Pub/Sub event bus for fanning out match events across connected WebSocket clients.
 * Automatically upgrades to Redis pub/sub when REDIS_URL is configured (G1: multi-instance scale).
 * Also exposes the Redis command client for global rate limiting and cross-instance presence.
 */
export class MatchPubSub extends EventEmitter {
  private redisPub: RedisCommandClient | null = null;
  private redisSub: {
    pSubscribe: (pattern: string, listener: (msg: string, ch: string) => void) => Promise<unknown>;
    quit: () => Promise<unknown>;
  } | null = null;
  public mode: 'memory' | 'redis' = 'memory';

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  getRedisClient(): RedisCommandClient | null {
    return this.mode === 'redis' ? this.redisPub : null;
  }

  async init(): Promise<void> {
    if (!config.redisUrl) {
      this.mode = 'memory';
      return;
    }

    try {
      const redisMod = await import('redis');
      const pub = redisMod.createClient({ url: config.redisUrl });
      const sub = pub.duplicate();
      pub.on('error', (err) => console.error('[Redis Pub] error:', err));
      sub.on('error', (err) => console.error('[Redis Sub] error:', err));

      await Promise.all([pub.connect(), sub.connect()]);
      await sub.pSubscribe('krikbuzz:match:*', (raw: string) => {
        try {
          const parsed = JSON.parse(raw) as PubSubMessage;
          if (parsed._origin === config.instanceId) return; // Already delivered locally
          this.emit(`match:${parsed.matchId}`, parsed);
        } catch {
          // ignore malformed pubsub message
        }
      });

      this.redisPub = pub as unknown as RedisCommandClient;
      this.redisSub = sub as unknown as typeof this.redisSub;
      this.mode = 'redis';
      console.log(`[PubSub] Connected to Redis (${config.redisUrl}) — multi-instance fan-out enabled.`);
    } catch (err) {
      console.warn('[PubSub] Redis unavailable, falling back to in-memory bus:', (err as Error).message);
      this.mode = 'memory';
    }
  }

  publish(matchId: string, event: Record<string, unknown> & { type: string }): void {
    const payload: PubSubMessage = {
      ...event,
      matchId,
      _origin: config.instanceId,
    };

    // Immediate local delivery for sub-millisecond in-process fan-out
    this.emit(`match:${matchId}`, payload);

    // Cross-instance broadcast via Redis if enabled
    if (this.redisPub) {
      void this.redisPub
        .publish(`krikbuzz:match:${matchId}`, JSON.stringify(payload))
        .catch((err) => console.error('[PubSub] Redis publish failed:', err));
    }
  }

  subscribe(matchId: string, listener: (msg: PubSubMessage) => void): () => void {
    const channel = `match:${matchId}`;
    this.on(channel, listener);
    return () => {
      this.off(channel, listener);
    };
  }

  /**
   * Publish this instance's active viewer count so simulator instances know if anyone
   * is watching on another WebSocket gateway replica (30s TTL).
   */
  reportPresence(matchId: string, count: number): void {
    if (!this.redisPub || count <= 0) return;
    const key = `krikbuzz:presence:${matchId}:${config.instanceId}`;
    void this.redisPub.set(key, String(count), { EX: 30 }).catch(() => undefined);
  }

  async hasRemoteViewers(matchId: string): Promise<boolean> {
    if (!this.redisPub) return false;
    try {
      const keys = await this.redisPub.keys(`krikbuzz:presence:${matchId}:*`);
      return keys.length > 0;
    } catch {
      return false;
    }
  }

  async close(): Promise<void> {
    if (this.redisSub) {
      await this.redisSub.quit().catch(() => undefined);
      this.redisSub = null;
    }
    if (this.redisPub) {
      await this.redisPub.quit().catch(() => undefined);
      this.redisPub = null;
    }
  }
}
