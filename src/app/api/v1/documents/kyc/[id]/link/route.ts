// Phase 79: GET /api/v1/documents/kyc/[id]/link — a download link for a stored KYC file, valid for
// 5 minutes and bound to the signed-in user. Customers get links only for their own files; KYC staff
// roles for any. Every link issued or refused is logged (kyc_document_access_log).
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { issueKycDocumentLink } from '@/lib/documents/kyc-document-store';
import { RBACGuard } from '@/lib/auth/rbac';
import { requireExactRole } from '@/lib/auth/route-auth';
import { KYC_FILE_ROLES, documentActor, documentErrorResponse } from '../_shared';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const auth = await RBACGuard.extractAuthVerified(req);
    requireExactRole(auth, KYC_FILE_ROLES);
    const actor = await documentActor(auth);
    const db = await PostgresConnectionManager.getClient();
    const link = await issueKycDocumentLink(db, String(id), actor);
    return NextResponse.json({ success: true, ...link }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return documentErrorResponse(err);
  }
}
