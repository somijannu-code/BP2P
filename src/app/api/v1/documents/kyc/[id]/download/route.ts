// Phase 79: GET /api/v1/documents/kyc/[id]/download?token=… — the decrypted file. Needs the caller's
// session AND a link issued to that same user in the last few minutes. Infected or quarantined files
// are never served. Every download, granted or refused, is logged.
import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { downloadKycDocument } from '@/lib/documents/kyc-document-store';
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
    const file = await downloadKycDocument(db, String(id), actor, req.nextUrl.searchParams.get('token') || '');
    const safeName = file.fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120) || 'document';
    return new NextResponse(new Uint8Array(file.bytes), {
      status: 200,
      headers: {
        'Content-Type': file.mimeType,
        'Content-Disposition': `attachment; filename="${safeName}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return documentErrorResponse(err);
  }
}
