// =============================================================================
// Transactional Outbox Pattern Service
// Guarantees: Atomic persistence of business domain events alongside entity updates
// Decouples: Synchronous API handlers from asynchronous workers (SMS, Bureau, PDF)
// =============================================================================

import { DatabaseClient } from '../../db/client';
import crypto from 'crypto';

export interface OutboxEvent<T = any> {
  id: bigint;
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: T;
  status: 'PENDING' | 'PUBLISHED' | 'FAILED' | 'DEAD_LETTER';
  retryCount: number;
  lastError?: string;
  createdAt: Date;
}

export class TransactionalOutbox {
  /**
   * Enqueues an outbox event inside the active database transaction
   */
  public static async recordEvent<T = any>(
    eventType: string,
    aggregateType: string,
    aggregateId: string,
    payload: T,
    client: DatabaseClient
  ): Promise<string> {
    const eventId = crypto.randomUUID();

    await client.query(
      `INSERT INTO transactional_outbox (
        event_id, event_type, aggregate_type, aggregate_id, payload, status
      ) VALUES ($1, $2, $3, $4, $5, 'PENDING');`,
      [
        eventId,
        eventType,
        aggregateType,
        aggregateId,
        JSON.stringify(payload),
      ]
    );

    return eventId;
  }

  /**
   * Fetches unhandled pending events for background dispatch
   */
  public static async fetchPendingEvents(
    batchSize: number = 20,
    client: DatabaseClient
  ): Promise<OutboxEvent[]> {
    const res = await client.query<any>(
      `SELECT * FROM transactional_outbox
       WHERE status = 'PENDING'
       ORDER BY id ASC
       LIMIT $1;`,
      [batchSize]
    );

    return res.rows.map(r => ({
      id: BigInt(r.id),
      eventId: r.event_id,
      eventType: r.event_type,
      aggregateType: r.aggregate_type,
      aggregateId: r.aggregate_id,
      payload: r.payload,
      status: r.status,
      retryCount: r.retry_count,
      lastError: r.last_error,
      createdAt: new Date(r.created_at),
    }));
  }

  /**
   * Marks an outbox event as successfully dispatched
   */
  public static async markPublished(
    eventId: string,
    client: DatabaseClient
  ): Promise<void> {
    await client.query(
      `UPDATE transactional_outbox
       SET status = 'PUBLISHED', published_at = CURRENT_TIMESTAMP
       WHERE event_id = $1;`,
      [eventId]
    );
  }

  /**
   * Records failure on outbox dispatch with exponential retry management
   */
  public static async markFailed(
    eventId: string,
    error: string,
    client: DatabaseClient
  ): Promise<void> {
    await client.query(
      `UPDATE transactional_outbox
       SET retry_count = retry_count + 1,
           last_error = $1,
           status = CASE WHEN retry_count + 1 >= 5 THEN 'DEAD_LETTER' ELSE 'PENDING' END
       WHERE event_id = $2;`,
      [error, eventId]
    );
  }
}
