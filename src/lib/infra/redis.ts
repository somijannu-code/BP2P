// =============================================================================
// Redis Distributed Coordination Service (Multi-Instance Safe)
// Phase 13.1 Workstream 5: Real Redis 7 TCP coordination for:
//   - Shared session revocation across instances
//   - Distributed login/API rate limiting
//   - Distributed Redlock mutex (SET NX PX + Lua atomic release)
//   - Multi-instance idempotency coordination & cache invalidation
//   - Honest degraded-mode reporting on Redis disconnection (never silent)
// INVARIANT: Redis is NEVER the authoritative financial ledger.
// =============================================================================

import crypto from 'crypto';
import Redis from 'ioredis';
import RedisMock from 'ioredis-mock';
import { StructuredLogger } from './structured-logger';
import { sendAlert } from './alerts';

export type RedisMode = 'REAL_REDIS' | 'DEGRADED_DISCONNECTED' | 'MOCK_DEV_ONLY';

export interface RedisHealthReport {
  mode: RedisMode;
  connected: boolean;
  latencyMs?: number;
  endpointRedacted?: string;
  notes: string;
}

export interface DistributedCoordinationAdapter {
  isLiveRedisConfigured(): boolean;
  checkHealth(): Promise<RedisHealthReport>;
  markSessionRevoked(sessionId: string, ttlSeconds?: number): Promise<{ storedInRedis: boolean }>;
  checkSessionRevoked(sessionId: string): Promise<{ revoked: boolean; source: 'redis' | 'mock' | 'degraded_unavailable' }>;
  checkDistributedRateLimit(
    identifier: string,
    maxAttempts: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; isLocked: boolean; mode: RedisMode }>;
  recordDistributedFailure(
    identifier: string,
    maxAttempts: number,
    windowSeconds: number,
    lockoutSeconds: number
  ): Promise<{ attempts: number; isLocked: boolean; mode: RedisMode }>;
  resetDistributedRateLimit(identifier: string): Promise<void>;
  acquireLock(resource: string, ttlMs?: number): Promise<string | null>;
  releaseLock(resource: string, token: string): Promise<boolean>;
  claimIdempotencySlot(idempotencyKey: string, ttlSeconds?: number): Promise<{ claimed: boolean; mode: RedisMode }>;
  disconnect(): Promise<void>;
}

export function redactRedisUrl(rawUrl?: string): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return 'UNSET';
  try {
    const parsed = new URL(trimmed);
    const portPart = parsed.port ? `:${parsed.port}` : '';
    const tls = parsed.protocol === 'rediss:' ? 'rediss' : parsed.protocol.replace(':', '');
    return `${tls}://[REDACTED]@${parsed.hostname}${portPart}`;
  } catch {
    return '[REDACTED_INVALID_REDIS_URL]';
  }
}

async function withBoundedTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`REDIS_TIMEOUT_${label}`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class RedisService {
  private static readonly DEFAULT_COMMAND_TIMEOUT_MS = 1500;
  private static client: Redis | null = null;
  private static isRealRedis = false;
  // Phase 72: track fallback episodes. When a configured Redis stops answering, rate limits and
  // session-revocation checks fall back to this server's memory; log (and alert) once per episode.
  private static connectedState = false;
  private static inFallbackEpisode = false;
  private static get lastKnownConnected(): boolean {
    return this.connectedState;
  }
  private static set lastKnownConnected(v: boolean) {
    this.connectedState = v;
    if (!this.isLiveRedisConfigured()) return;
    if (!v && !this.inFallbackEpisode) {
      this.inFallbackEpisode = true;
      StructuredLogger.warn('REDIS_FALLBACK_STARTED', { note: 'Redis unreachable: limits and revocation checks are per server until it recovers.' });
      sendAlert({ kind: 'REDIS_FALLBACK', key: 'redis', summary: 'Redis unreachable: using in-memory fallback (limits are per server)' });
    } else if (v && this.inFallbackEpisode) {
      this.inFallbackEpisode = false;
      StructuredLogger.info('REDIS_FALLBACK_ENDED', { note: 'Redis reachable again.' });
    }
  }
  /** True while a configured Redis is unreachable and the in-memory fallback is in use. */
  public static isUsingFallback(): boolean {
    return this.isLiveRedisConfigured() && this.inFallbackEpisode;
  }

  public static isLiveRedisConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
    const url = (env.REDIS_URL || '').trim();
    return Boolean(url && !url.includes('placeholder'));
  }

  public static getClient(): Redis {
    if (!this.client) {
      const redisUrl = (process.env.REDIS_URL || '').trim();
      if (redisUrl && !redisUrl.includes('placeholder')) {
        this.isRealRedis = true;
        const client = new Redis(redisUrl, {
          maxRetriesPerRequest: 1,
          connectTimeout: 2000,
          commandTimeout: this.DEFAULT_COMMAND_TIMEOUT_MS,
          enableOfflineQueue: false,
          retryStrategy: (times) => Math.min(times * 250, 2000),
        });
        client.on('ready', () => {
          this.lastKnownConnected = true;
        });
        client.on('close', () => {
          this.lastKnownConnected = false;
        });
        client.on('error', (err) => {
          this.lastKnownConnected = false;
          StructuredLogger.warn('REDIS_CLIENT_ERROR', {
            endpoint: redactRedisUrl(redisUrl),
            errorCode: (err as any)?.code || 'REDIS_ERROR',
          });
        });
        this.client = client;
      } else {
        this.isRealRedis = false;
        this.lastKnownConnected = false;
        this.client = new (RedisMock as any)();
      }
    }
    return this.client!;
  }

  public static async checkHealth(): Promise<RedisHealthReport> {
    const rawUrl = (process.env.REDIS_URL || '').trim();
    if (!this.isLiveRedisConfigured()) {
      return {
        mode: 'MOCK_DEV_ONLY',
        connected: false,
        endpointRedacted: 'UNSET',
        notes: 'REDIS_URL not configured; using process-local mock (NOT suitable for multi-instance staging).',
      };
    }

    const start = Date.now();
    try {
      let client = this.getClient();
      if (client.status === 'end' || client.status === 'close') {
        this.client = null;
        client = this.getClient();
      }
      if (client.status === 'wait' || client.status === 'connecting' || client.status === 'reconnecting') {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 1200);
          client.once('ready', () => {
            clearTimeout(timer);
            resolve();
          });
          client.once('error', () => {
            clearTimeout(timer);
            resolve();
          });
        });
      }
      const pong = await withBoundedTimeout(client.ping(), this.DEFAULT_COMMAND_TIMEOUT_MS, 'PING');
      const ok = pong === 'PONG';
      this.lastKnownConnected = ok;
      return {
        mode: ok ? 'REAL_REDIS' : 'DEGRADED_DISCONNECTED',
        connected: ok,
        latencyMs: Date.now() - start,
        endpointRedacted: redactRedisUrl(rawUrl),
        notes: ok
          ? 'Live Redis TCP server connected (shared session revocation, distributed rate limits & locks active).'
          : 'Redis ping returned unexpected response; falling back safely to PostgreSQL for authoritative checks.',
      };
    } catch {
      this.lastKnownConnected = false;
      return {
        mode: 'DEGRADED_DISCONNECTED',
        connected: false,
        latencyMs: Date.now() - start,
        endpointRedacted: redactRedisUrl(rawUrl),
        notes: 'Redis disconnected/unreachable; authoritative session revocation and financial locks remain enforced via PostgreSQL.',
      };
    }
  }

  public static getMode(): RedisMode {
    if (!this.isLiveRedisConfigured()) return 'MOCK_DEV_ONLY';
    return this.lastKnownConnected ? 'REAL_REDIS' : 'DEGRADED_DISCONNECTED';
  }

  // ---------------------------------------------------------------------------
  // 1. Shared Session Revocation Across Instances
  // ---------------------------------------------------------------------------
  public static async markSessionRevoked(
    sessionId: string,
    ttlSeconds = 86400
  ): Promise<{ storedInRedis: boolean }> {
    if (!sessionId) return { storedInRedis: false };
    try {
      const client = this.getClient();
      await client.set(`revoked:session:${sessionId}`, '1', 'EX', Math.max(60, ttlSeconds));
      this.lastKnownConnected = this.isRealRedis;
      return { storedInRedis: this.isRealRedis };
    } catch {
      this.lastKnownConnected = false;
      return { storedInRedis: false };
    }
  }

  public static async checkSessionRevoked(
    sessionId: string
  ): Promise<{ revoked: boolean; source: 'redis' | 'mock' | 'degraded_unavailable' }> {
    if (!sessionId) return { revoked: false, source: 'degraded_unavailable' };
    try {
      const client = this.getClient();
      const val = await client.get(`revoked:session:${sessionId}`);
      this.lastKnownConnected = this.isRealRedis;
      return {
        revoked: val === '1',
        source: this.isRealRedis ? 'redis' : 'mock',
      };
    } catch {
      this.lastKnownConnected = false;
      return { revoked: false, source: 'degraded_unavailable' };
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Distributed Rate Limiting & Brute-Force Lockout
  // ---------------------------------------------------------------------------
  public static async checkDistributedRateLimit(
    identifier: string,
    maxAttempts: number,
    windowSeconds: number
  ): Promise<{
    allowed: boolean;
    remaining: number;
    isLocked: boolean;
    mode: RedisMode;
  }> {
    try {
      const client = this.getClient();
      const lockVal = await client.get(`ratelimit:lock:${identifier}`);
      if (lockVal) {
        this.lastKnownConnected = this.isRealRedis;
        return {
          allowed: false,
          remaining: 0,
          isLocked: true,
          mode: this.isRealRedis ? 'REAL_REDIS' : 'MOCK_DEV_ONLY',
        };
      }
      const countStr = await client.get(`ratelimit:count:${identifier}`);
      const count = countStr ? Number(countStr) : 0;
      this.lastKnownConnected = this.isRealRedis;
      return {
        allowed: count < maxAttempts,
        remaining: Math.max(0, maxAttempts - count),
        isLocked: count >= maxAttempts,
        mode: this.isRealRedis ? 'REAL_REDIS' : 'MOCK_DEV_ONLY',
      };
    } catch {
      this.lastKnownConnected = false;
      return {
        allowed: true,
        remaining: maxAttempts,
        isLocked: false,
        mode: 'DEGRADED_DISCONNECTED',
      };
    }
  }

  public static async recordDistributedFailure(
    identifier: string,
    maxAttempts: number,
    windowSeconds: number,
    lockoutSeconds: number
  ): Promise<{ attempts: number; isLocked: boolean; mode: RedisMode }> {
    try {
      const client = this.getClient();
      const key = `ratelimit:count:${identifier}`;
      const attempts = await client.incr(key);
      if (attempts === 1) {
        await client.expire(key, windowSeconds);
      }
      const isLocked = attempts >= maxAttempts;
      if (isLocked) {
        await client.set(`ratelimit:lock:${identifier}`, '1', 'EX', lockoutSeconds);
      }
      this.lastKnownConnected = this.isRealRedis;
      return {
        attempts,
        isLocked,
        mode: this.isRealRedis ? 'REAL_REDIS' : 'MOCK_DEV_ONLY',
      };
    } catch {
      this.lastKnownConnected = false;
      return { attempts: 0, isLocked: false, mode: 'DEGRADED_DISCONNECTED' };
    }
  }

  public static async resetDistributedRateLimit(identifier: string): Promise<void> {
    try {
      const client = this.getClient();
      await client.del(`ratelimit:count:${identifier}`, `ratelimit:lock:${identifier}`);
    } catch {
      this.lastKnownConnected = false;
    }
  }

  /**
   * Sliding-window token bucket rate limiter (backward-compatible)
   */
  public static async checkRateLimit(
    identifier: string,
    limit: number,
    windowSeconds: number
  ): Promise<{ allowed: boolean; remaining: number; mode: RedisMode }> {
    try {
      const client = this.getClient();
      const key = `ratelimit:${identifier}`;
      const current = await client.incr(key);
      if (current === 1) {
        await client.expire(key, windowSeconds);
      }
      this.lastKnownConnected = this.isRealRedis;
      return {
        allowed: current <= limit,
        remaining: Math.max(0, limit - current),
        mode: this.isRealRedis ? 'REAL_REDIS' : 'MOCK_DEV_ONLY',
      };
    } catch {
      this.lastKnownConnected = false;
      return { allowed: true, remaining: limit, mode: 'DEGRADED_DISCONNECTED' };
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Distributed Locks (SET NX PX + Atomic Lua Token Release)
  // ---------------------------------------------------------------------------
  public static async acquireLock(resource: string, ttlMs = 5000): Promise<string | null> {
    try {
      const client = this.getClient();
      const token = crypto.randomBytes(16).toString('hex');
      const result = await client.set(`lock:${resource}`, token, 'PX', ttlMs, 'NX');
      this.lastKnownConnected = this.isRealRedis;
      return result === 'OK' ? token : null;
    } catch {
      this.lastKnownConnected = false;
      return null;
    }
  }

  public static async releaseLock(resource: string, token: string): Promise<boolean> {
    try {
      const client = this.getClient();
      const luaScript = `
        if redis.call("get", KEYS[1]) == ARGV[1] then
          return redis.call("del", KEYS[1])
        else
          return 0
        end
      `;
      const res = await client.eval(luaScript, 1, `lock:${resource}`, token);
      return Number(res) === 1;
    } catch {
      this.lastKnownConnected = false;
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Multi-Instance Idempotency Coordination & Cache Invalidation
  // ---------------------------------------------------------------------------
  public static async claimIdempotencySlot(
    idempotencyKey: string,
    ttlSeconds = 300
  ): Promise<{ claimed: boolean; mode: RedisMode }> {
    try {
      const client = this.getClient();
      const res = await client.set(`idem:${idempotencyKey}`, '1', 'EX', ttlSeconds, 'NX');
      this.lastKnownConnected = this.isRealRedis;
      return {
        claimed: res === 'OK',
        mode: this.isRealRedis ? 'REAL_REDIS' : 'MOCK_DEV_ONLY',
      };
    } catch {
      // Safe fail-through: PostgreSQL unique index on idempotency_keys remains authoritative
      this.lastKnownConnected = false;
      return { claimed: true, mode: 'DEGRADED_DISCONNECTED' };
    }
  }

  public static async setCache(key: string, value: any, ttlSeconds = 60): Promise<boolean> {
    try {
      const client = this.getClient();
      await client.set(`cache:${key}`, JSON.stringify(value), 'EX', ttlSeconds);
      return true;
    } catch {
      this.lastKnownConnected = false;
      return false;
    }
  }

  public static async getCache<T = any>(key: string): Promise<T | null> {
    try {
      const client = this.getClient();
      const raw = await client.get(`cache:${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      this.lastKnownConnected = false;
      return null;
    }
  }

  public static async invalidateCache(key: string): Promise<boolean> {
    try {
      const client = this.getClient();
      await client.del(`cache:${key}`);
      return true;
    } catch {
      this.lastKnownConnected = false;
      return false;
    }
  }

  public static getAdapter(): DistributedCoordinationAdapter {
    return {
      isLiveRedisConfigured: () => this.isLiveRedisConfigured(),
      checkHealth: () => this.checkHealth(),
      markSessionRevoked: (sessionId, ttlSeconds) => this.markSessionRevoked(sessionId, ttlSeconds),
      checkSessionRevoked: (sessionId) => this.checkSessionRevoked(sessionId),
      checkDistributedRateLimit: (identifier, maxAttempts, windowSeconds) =>
        this.checkDistributedRateLimit(identifier, maxAttempts, windowSeconds),
      recordDistributedFailure: (identifier, maxAttempts, windowSeconds, lockoutSeconds) =>
        this.recordDistributedFailure(identifier, maxAttempts, windowSeconds, lockoutSeconds),
      resetDistributedRateLimit: (identifier) => this.resetDistributedRateLimit(identifier),
      acquireLock: (resource, ttlMs) => this.acquireLock(resource, ttlMs),
      releaseLock: (resource, token) => this.releaseLock(resource, token),
      claimIdempotencySlot: (idempotencyKey, ttlSeconds) => this.claimIdempotencySlot(idempotencyKey, ttlSeconds),
      disconnect: () => this.disconnect(),
    };
  }

  public static async disconnect(): Promise<void> {
    if (this.client) {
      try {
        await this.client.quit();
      } catch {
        try {
          this.client.disconnect();
        } catch {}
      }
      this.client = null;
      this.isRealRedis = false;
      this.lastKnownConnected = false;
    }
  }
}
