// Phase 95: what both customer pages (borrower and lender) show, read once and masked once.

import type { DatabaseClient } from '@/db/client';
import type { AuthContext } from '@/lib/auth/rbac';
import { AdminRbacService } from './admin-rbac';
import { staffLabel } from './staff-names';
import { maskMobile } from './lists/query';
import { KYC_DOCUMENT_STAFF_ROLES } from '@/lib/documents/kyc-document-store';

export interface ContactState {
  email: string; emailConfirmed: boolean;
  mobileMasked: string | null; mobileConfirmedAt: string | null;
  /** False until migration 072 is applied: then nobody can say whether a number was confirmed. */
  mobileConfirmationTracked: boolean;
  preferredLanguage: string | null;
}

export async function contactState(db: DatabaseClient, participantId: string): Promise<ContactState> {
  const r = (await db.query<any>(
    `SELECT p.email, p.mobile_number, p.preferred_language, u.email_verified, to_jsonb(p) ->> 'mobile_confirmed_at' AS mobile_confirmed_at,
            to_jsonb(p) ? 'mobile_confirmed_at' AS tracked
       FROM participants p LEFT JOIN auth_users u ON u.participant_id = p.id AND u.role IN ('BORROWER', 'LENDER') WHERE p.id = $1::bigint;`, [participantId])).rows[0];
  return {
    email: r.email, emailConfirmed: Boolean(r.email_verified),
    mobileMasked: maskMobile(r.mobile_number), mobileConfirmedAt: r.mobile_confirmed_at ? new Date(r.mobile_confirmed_at).toISOString() : null,
    mobileConfirmationTracked: Boolean(r.tracked), preferredLanguage: r.preferred_language || null,
  };
}

/** Counts for everyone who can open the customer; the complaints themselves only for roles that can open complaints. */
export async function complaintsOf(db: DatabaseClient, auth: AuthContext, participantId: string) {
  const rows = (await db.query<any>(
    `SELECT id, ticket_number, category, subject, status, priority, created_at FROM grievance_tickets WHERE participant_id = $1::bigint ORDER BY created_at DESC;`, [participantId])).rows;
  const visible = AdminRbacService.hasPermission(auth, 'VIEW_GRIEVANCES');
  return {
    total: rows.length, open: rows.filter((g) => !['RESOLVED', 'CLOSED'].includes(g.status)).length,
    restricted: !visible, items: visible ? rows : [],
  };
}

export async function documentsOf(db: DatabaseClient, auth: AuthContext, participantId: string, allowed: boolean) {
  const items = allowed ? (await db.query<any>(
    `SELECT d.id, d.document_type, d.file_name, d.mime_type, d.file_size_bytes, d.file_hash_sha256, d.verification_status, d.malware_scan_status, d.created_at,
            COALESCE((to_jsonb(d) ->> 'has_stored_file')::boolean, FALSE) AS has_stored_file
       FROM kyc_documents d WHERE d.participant_id = $1::bigint ORDER BY d.created_at DESC;`, [participantId])).rows : [];
  return { restricted: !allowed, canOpenFiles: allowed && (KYC_DOCUMENT_STAFF_ROLES as readonly string[]).includes(auth.role), items };
}

/** Notes marked for compliance only stay with the roles that supervise compliance. */
export async function notesOf(db: DatabaseClient, auth: AuthContext, entityType: 'BORROWER' | 'LENDER', participantId: string) {
  const seesRestricted = ['ADMIN', 'COMPLIANCE', 'AUDITOR'].includes(auth.role);
  const viewerId = auth.authUserId || Number(auth.userId);
  const rows = (await db.query<any>(
    `SELECT n.id, n.author_auth_user_id, n.author_role, n.visibility, n.note_text, n.created_at, au.display_name AS author_display_name
       FROM admin_operational_notes n LEFT JOIN auth_users au ON au.id = n.author_auth_user_id
      WHERE n.entity_type = $1::text AND n.entity_id = $2::text AND ($3::boolean OR n.visibility <> 'COMPLIANCE_RESTRICTED')
      ORDER BY n.created_at DESC, n.id DESC;`, [entityType, participantId, seesRestricted])).rows;
  return rows.map(({ author_display_name, ...n }) => ({ ...n, author_label: staffLabel(n.author_auth_user_id, n.author_role, viewerId, author_display_name) }));
}
