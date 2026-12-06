// Resolves the lender participant strictly from the session's auth user (no fallback to the user id).
import { PostgresConnectionManager } from '@/db/client';

export async function requireLenderParticipantId(authUserId: number): Promise<string> {
  const db = await PostgresConnectionManager.getClient();
  const row = (await db.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [authUserId])).rows[0];
  if (!row?.participant_id) throw new Error('Unauthorized: this login is not linked to a lender account.');
  return String(row.participant_id);
}
