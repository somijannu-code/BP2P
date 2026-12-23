// =============================================================================
// Phase 96: Single-use MFA recovery codes (SHA-256 hashed, domain-separated).
// Plaintext codes are returned ONCE at generation; only hashes are persisted.
// =============================================================================

import crypto from 'crypto';
import type { DatabaseClient } from '@/db/client';

// Unambiguous Crockford-like alphabet (no 0/O/1/I/L).
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function normalizeCode(raw: string): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function hashCode(authUserId: number | string, normalized: string): string {
  return crypto
    .createHash('sha256')
    .update(`bankscart-mfa-recovery-v1:${String(authUserId)}:${normalized}`)
    .digest('hex');
}

function randomCode(): string {
  const bytes = crypto.randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `${out.slice(0, 4)}-${out.slice(4, 8)}`;
}

export class MfaRecoveryService {
  /** Replaces any prior codes for this user with `count` fresh single-use codes. */
  public static async generateCodes(db: DatabaseClient, authUserId: number, count = 10): Promise<string[]> {
    const safeCount = Math.max(4, Math.min(16, Math.trunc(count)));
    const plaintext: string[] = [];
    const seen = new Set<string>();
    while (plaintext.length < safeCount) {
      const code = randomCode();
      if (seen.has(code)) continue;
      seen.add(code);
      plaintext.push(code);
    }

    await db.query(`DELETE FROM mfa_recovery_codes WHERE auth_user_id = $1;`, [authUserId]);
    for (const code of plaintext) {
      const hash = hashCode(authUserId, normalizeCode(code));
      await db.query(
        `INSERT INTO mfa_recovery_codes (auth_user_id, code_hash) VALUES ($1, $2);`,
        [authUserId, hash]
      );
    }
    return plaintext;
  }

  /** Atomically verifies and marks one recovery code as used (returns true at most once). */
  public static async consumeCode(db: DatabaseClient, authUserId: number, rawCode: string): Promise<boolean> {
    const normalized = normalizeCode(rawCode);
    if (normalized.length !== 8) return false;
    const hash = hashCode(authUserId, normalized);
    const res = await db.query<{ id: string }>(
      `UPDATE mfa_recovery_codes
       SET used_at = CURRENT_TIMESTAMP
       WHERE auth_user_id = $1 AND code_hash = $2 AND used_at IS NULL
       RETURNING id;`,
      [authUserId, hash]
    );
    return res.rows.length === 1;
  }

  /** Counts unused recovery codes remaining for this user. */
  public static async countRemaining(db: DatabaseClient, authUserId: number): Promise<number> {
    const res = await db.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM mfa_recovery_codes WHERE auth_user_id = $1 AND used_at IS NULL;`,
      [authUserId]
    );
    return Number(res.rows[0]?.n || 0);
  }
}
