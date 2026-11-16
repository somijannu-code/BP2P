// =============================================================================
// Distributed Idempotency Guard & Request Cache
// Fulfills: Exactly-once execution for financial mutations and webhook callbacks
// Storage: Multi-tier (Redis ephemeral lock + PostgreSQL durable audit table)
// =============================================================================

import { DatabaseClient } from '../../db/client';
import { RedisService } from './redis';
import crypto from 'crypto';

export interface IdempotencyRecord {
  key: string;
  userId?: bigint;
  endpoint: string;
  requestHash: string;
  responseStatus: number;
  responseBody: any;
  createdAt: Date;
}

export class IdempotencyGuard {
  /**
   * Computes a SHA-256 fingerprint of the request payload
   */
  public static hashPayload(payload: any): string {
    const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload || {});
    return crypto.createHash('sha256').update(serialized).digest('hex');
  }

  /**
   * Intercepts a request using the idempotency key.
   * If already processed: returns cached response.
   * If in-flight: throws 409 Conflict error.
   * If new: acquires lock and allows execution.
   */
  public static async checkOrLock(
    key: string,
    endpoint: string,
    payload: any,
    client: DatabaseClient,
    ttlSeconds: number = 60
  ): Promise<{ isReplay: boolean; cachedResponse?: { status: number; body: any } }> {
    const requestHash = this.hashPayload(payload);

    // 1. Check Durable PostgreSQL Storage
    const existing = await client.query<any>(
      'SELECT key, request_hash, response_status, response_body FROM idempotency_keys WHERE key = $1;',
      [key]
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0];
      if (row.request_hash !== requestHash) {
        throw new Error(
          `Idempotency Conflict: Key '${key}' was previously used with a different request payload. Reusing keys across different payloads is strictly prohibited.`
        );
      }
      return {
        isReplay: true,
        cachedResponse: {
          status: row.response_status,
          body: row.response_body,
        },
      };
    }

    // 2. Check Ephemeral Redis Lock (Detect concurrent in-flight requests)
    const redisLockKey = `idemp_lock:${key}`;
    const token = await RedisService.acquireLock(redisLockKey, ttlSeconds * 1000);
    if (!token) {
      throw new Error(`Transaction In-Flight: Request with idempotency key '${key}' is currently executing. Please wait.`);
    }

    return { isReplay: false };
  }

  /**
   * Commits the operation response into durable storage and releases the in-flight lock
   */
  public static async saveResponse(
    key: string,
    userId: bigint | undefined,
    endpoint: string,
    payload: any,
    responseStatus: number,
    responseBody: any,
    client: DatabaseClient
  ): Promise<void> {
    const requestHash = this.hashPayload(payload);
    const lockedUntil = new Date(Date.now() + 86400000); // 24 hours retention

    await client.query(
      `INSERT INTO idempotency_keys (
        key, user_id, endpoint, request_hash, response_status, response_body, locked_until
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (key) DO NOTHING;`,
      [
        key,
        userId ? userId.toString() : null,
        endpoint,
        requestHash,
        responseStatus,
        JSON.stringify(responseBody),
        lockedUntil.toISOString(),
      ]
    );

    // Release Redis lock
    await RedisService.releaseLock(`idemp_lock:${key}`, '');
  }
}
