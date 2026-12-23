// =============================================================================
// Phase 21 Workstream A16: Controlled Document Vault Metadata API
// GET /api/v1/admin/documents -> Masked vault metadata only (KMS/WORM NOT_INTEGRATED)
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { DocumentVaultService } from '@/lib/security/document-vault';
import { SERVICING_EVIDENCE_STORAGE_ARCHITECTURE } from '@/lib/servicing/evidence-storage';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_DOCUMENT_VAULT');
    const db = await PostgresConnectionManager.getClient();

    const sp = req.nextUrl.searchParams;
    const status = sp.get('status')?.trim();
    const documentType = sp.get('documentType')?.trim();
    const page = Math.max(1, parseInt(sp.get('page') || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(sp.get('limit') || '25', 10) || 25));
    const offset = (page - 1) * limit;

    const conditions: string[] = ['1=1'];
    const params: any[] = [];
    if (status) {
      params.push(status);
      conditions.push(`d.verification_status = $${params.length}`);
    }
    if (documentType) {
      params.push(documentType);
      conditions.push(`d.document_type = $${params.length}`);
    }
    const whereClause = conditions.join(' AND ');

    const [countRes, rowsRes] = await Promise.all([
      db.query<any>(`SELECT COUNT(*)::int AS total FROM kyc_documents d WHERE ${whereClause};`, params),
      db.query<any>(
        `SELECT d.id, d.participant_id, p.participant_type, d.document_type, d.file_name,
                d.mime_type, d.file_size_bytes, d.file_hash_sha256, d.is_encrypted,
                d.encryption_algorithm, d.malware_scan_status, d.has_stored_file,
                d.verification_status, d.verified_by_user_id, d.verified_at, d.created_at
         FROM kyc_documents d
         JOIN participants p ON p.id = d.participant_id
         WHERE ${whereClause}
         ORDER BY d.created_at DESC
         LIMIT $${params.length + 1} OFFSET $${params.length + 2};`,
        [...params, limit, offset]
      ),
    ]);

    await recordAdminAuditEvent({
      auth,
      actionType: 'ADMIN_DOCUMENT_VAULT_LIST_VIEWED',
      targetEntityType: 'KYC_DOCUMENTS',
      targetEntityId: 'METADATA_REGISTER',
      details: { page, limit, returnedCount: rowsRes.rows.length },
      client: db,
    });

    return NextResponse.json({
      success: true,
      keyManagementStatus: DocumentVaultService.getKeyManagementStatus(),
      servicingEvidenceArchitecture: SERVICING_EVIDENCE_STORAGE_ARCHITECTURE,
      pagination: { page, limit, total: Number(countRes.rows[0]?.total || 0) },
      documents: rowsRes.rows,
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
