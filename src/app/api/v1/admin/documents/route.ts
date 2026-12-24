// =============================================================================
// Phase 21 Workstream A16: Controlled Document Vault Metadata API
// GET /api/v1/admin/documents -> Masked vault metadata only (KMS/WORM NOT_INTEGRATED)
// =============================================================================

import { NextRequest } from 'next/server';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { DocumentVaultService } from '@/lib/security/document-vault';
import { SERVICING_EVIDENCE_STORAGE_ARCHITECTURE } from '@/lib/servicing/evidence-storage';
import { recordAdminAuditEvent } from '@/lib/admin/audit-logger';
import { KYC_DOCUMENT_STAFF_ROLES } from '@/lib/documents/kyc-document-store';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { CUSTOMER_NAME, customerJoins } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const LIST: ListSpec = {
  meta: LISTS.documents,
  select: `d.id, d.participant_id, p.participant_type, ${CUSTOMER_NAME} AS customer_name, d.document_type, d.file_name,
           d.mime_type, d.file_size_bytes, d.file_hash_sha256, d.is_encrypted,
           d.encryption_algorithm, d.malware_scan_status, d.verification_status,
           d.verified_by_user_id, d.verified_at, d.created_at,
           COALESCE((to_jsonb(d) ->> 'has_stored_file')::boolean, FALSE) AS has_stored_file`,
  from: `kyc_documents d JOIN participants p ON p.id = d.participant_id ${customerJoins('p.id')}`,
  search: ['d.file_name', 'd.participant_id', CUSTOMER_NAME],
  filters: { status: 'd.verification_status', documentType: 'd.document_type', scan: 'd.malware_scan_status' },
  ids: { customer: 'd.participant_id' },
  date: { sql: 'd.created_at', type: 'timestamp' },
  sorts: { uploaded: 'd.created_at', type: 'd.document_type' },
  thenBy: 'd.created_at DESC',
  tie: 'd.id',
  csv: [
    ['Customer number', (r) => r.participant_id], ['Customer', (r) => r.customer_name], ['Document', (r) => r.document_type], ['File name', (r) => r.file_name],
    ['Status', (r) => r.verification_status], ['Virus scan', (r) => r.malware_scan_status], ['File fingerprint (SHA-256)', (r) => r.file_hash_sha256],
    ['Uploaded', (r) => indiaDate(r.created_at)],
  ],
};

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_DOCUMENT_VAULT');
    const db = await PostgresConnectionManager.getClient();
    return await listResponse({
      req, auth, db, spec: LIST,
      json: async (list) => {
        await recordAdminAuditEvent({
          auth,
          actionType: 'ADMIN_DOCUMENT_VAULT_LIST_VIEWED',
          targetEntityType: 'KYC_DOCUMENTS',
          targetEntityId: 'METADATA_REGISTER',
          details: { page: list.page, limit: list.limit, returnedCount: list.rows.length },
          client: db,
        });
        return {
          keyManagementStatus: DocumentVaultService.getKeyManagementStatus(),
          servicingEvidenceArchitecture: SERVICING_EVIDENCE_STORAGE_ARCHITECTURE,
          /** Phase 90: whether this person's role may open the files (the file link checks it again and logs it). */
          canOpenFiles: (KYC_DOCUMENT_STAFF_ROLES as readonly string[]).includes(auth.role),
          documents: list.rows,
        };
      },
    });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
