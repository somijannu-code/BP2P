// =============================================================================
// Redis Connection Manager & Distributed Mutex (Redlock)
// Supports: Live Redis (ioredis) with automatic fallback to in-process ioredis-mock
// Responsibilities: Ephemeral locks, Token Bucket rate limiting, Outbox coordination
// INVARIANT: Redis is NEVER the authoritative financial ledger
// =============================================================================

import Redis from 'ioredis';
import RedisMock from 'ioredis-mock';

export class RedisService {
  private static client: Redis | null = null;

  public static getClient(): Redis {
    if (!this.client) {
      const redisUrl = process.env.REDIS_URL;
      if (redisUrl && !redisUrl.includes('placeholder')) {
        try {
          this.client = new Redis(redisUrl, {
            maxRetriesPerRequest: 3,
            connectTimeout: 2000,
            lazyConnect: true,
          });
          console.log('Redis client configured for live Redis server.');
        } catch (err) {
          console.warn('Failed to connect to live Redis; using in-memory mock:', (err as Error).message);
          this.client = new (RedisMock as any)();
        }
      } else {
        this.client = new (RedisMock as any)();
        console.log('Redis initialized in mock in-process mode for development/testing.');
      }
    }
    return this.client!;
  }

  /**
   * Acquires a distributed lock using the Redis Redlock algorithm (SET NX PX)
   *
   * @param resource e.g. "lock:loan:101"
   * @param ttlMs Time-to-live in milliseconds (e.g. 5000ms)
   * @returns Lock token if acquired, or null if contested
   */
  public static async acquireLock(resource: string, ttlMs: number = 5000): Promise<string | null> {
    const client = this.getClient();
    const token = Math.random().toString(36).substring(2) + Date.now().toString(36);
    const result = await client.set(resource, token, 'PX', ttlMs, 'NX');
    return result === 'OK' ? token : null;
  }

  /**
   * Releases a distributed lock safely using a Lua script to ensure token ownership
   */
  public static async releaseLock(resource: string, token: string): Promise<boolean> {
    const client = this.getClient();
    // Lua script: release ONLY if token matches
    const luaScript = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      else
        return 0
      end
    `;
    const res = await client.eval(luaScript, 1, resource, token);
    return res === 1;
  }

  /**
   * Sliding-window token bucket rate limiter
   */
  public static async checkRateLimit(
    identifier: string,
    limit: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number }> {
    const client = this.getClient();
    const key = `ratelimit:${identifier}`;
    const current = await client.incr(key);

    if (current === 1) {
      await client.expire(key, windowSeconds);
    }

    const remaining = Math.max(0, limit - current);
    return {
      allowed: current <= limit,
      remaining,
    };
  }

  public static async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.quit();
      this.client = null;
    }
  }
}
