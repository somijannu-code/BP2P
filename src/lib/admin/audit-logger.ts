// =============================================================================
// Phase 21 Admin & Compliance Immutable Audit Logger
// Strips sensitive credentials / raw Aadhaar / raw PAN before writing audit_events
// =============================================================================

import { PostgresConnectionManager, DatabaseClient } from '@/db/client';
import { AuthContext } from '@/lib/auth/rbac';

const SENSITIVE_KEY_PATTERN = /(password|token|secret|aadhaar|pan_number|panNumber|rawPan|rawAadhaar|otp|cvv|pin|private_key)/i;

export function sanitizeAuditDetails(value: any): any {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') {
    // Redact raw 12-digit Aadhaar patterns or raw PAN patterns if accidentally passed
    return value
      .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[REDACTED_AADHAAR]')
      .replace(/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[REDACTED_PAN]');
  }
  if (Array.isArray(value)) return value.map(sanitizeAuditDetails);
  if (typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeAuditDetails(v);
      }
    }
    return out;
  }
  return value;
}

export async function recordAdminAuditEvent(params: {
  auth: AuthContext;
  actionType: string;
  targetEntityType: string;
  targetEntityId: string;
  ipAddress?: string;
  userAgent?: string;
  details?: Record<string, any>;
  client?: DatabaseClient;
}): Promise<void> {
  const db = params.client || (await PostgresConnectionManager.getClient());
  const actorId = params.auth.authUserId || (params.auth.userId ? Number(params.auth.userId) : null);
  const safeDetails = sanitizeAuditDetails({
    ...(params.details || {}),
    sessionId: params.auth.sessionId ? `${params.auth.sessionId.slice(0, 8)}...` : null,
  });

  await db.query(
    `INSERT INTO audit_events (
       actor_id, actor_role, action_type, target_entity_type,
       target_entity_id, ip_address, user_agent, details
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb);`,
    [
      actorId && !isNaN(actorId) ? actorId : null,
      params.auth.role,
      params.actionType,
      params.targetEntityType,
      String(params.targetEntityId),
      params.ipAddress || '127.0.0.1',
      params.userAgent || null,
      JSON.stringify(safeDetails),
    ]
  );
}
