// Phase 79: shared helpers for the KYC document file routes. Not a route.
import { NextResponse } from 'next/server';
import { redactInternal } from '@/lib/http/safe-error';
import { RBACGuard, type AuthContext, type UserRole } from '@/lib/auth/rbac';
import { resolveActorUserId } from '@/lib/auth/route-auth';
import { PostgresConnectionManager } from '@/db/client';
import { KYC_DOCUMENT_STAFF_ROLES, KycDocumentAccessError, type DocumentActor } from '@/lib/documents/kyc-document-store';
import { SecretNotConfiguredError } from '@/lib/security/vault-keys';

/** Customers (own files only; checked in the store) and the KYC staff roles. */
export const KYC_FILE_ROLES: UserRole[] = ['BORROWER', 'LENDER', ...(KYC_DOCUMENT_STAFF_ROLES as readonly UserRole[])];

/** Call after RBACGuard.extractAuthVerified + requireExactRole(auth, KYC_FILE_ROLES) in the route. */
export async function documentActor(auth: AuthContext): Promise<DocumentActor> {
  const userId = resolveActorUserId(auth);
  const db = await PostgresConnectionManager.getClient();
  const row = (await db.query(`SELECT participant_id FROM auth_users WHERE id = $1;`, [userId])).rows[0];
  return { userId, role: auth.role, participantId: row?.participant_id ? String(row.participant_id) : null };
}

export function documentErrorResponse(err: unknown): NextResponse {
  if (err instanceof KycDocumentAccessError) {
    return NextResponse.json({ success: false, code: err.code, error: redactInternal(err.message) }, { status: err.status });
  }
  if (err instanceof SecretNotConfiguredError) {
    return NextResponse.json({ success: false, code: 'DOCUMENT_VAULT_NOT_CONFIGURED', error: 'Document storage is not set up on this server yet.' }, { status: 503 });
  }
  return RBACGuard.handleAuthError(err);
}
