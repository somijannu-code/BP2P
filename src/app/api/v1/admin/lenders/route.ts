// =============================================================================
// Phase 21 Workstream E: Controlled Lender Operations Directory API
// GET /api/v1/admin/lenders -> Lender directory, CA cert status & commitments summary
// Phase 95: built on the shared staff list engine (src/lib/admin/lists).
// =============================================================================

import { NextRequest } from 'next/server';
import { seesSanctionsCases } from '@/lib/compliance/maker-checker';
import { PostgresConnectionManager } from '@/db/client';
import { AdminRbacService } from '@/lib/admin/admin-rbac';
import { LISTS } from '@/lib/admin/lists/meta';
import { listResponse, type ListSpec } from '@/lib/admin/lists/query';
import { csvRupees } from '@/lib/admin/lists/csv';
import { CUSTOMER_NAME, customerJoins, kycStateFilter, latestKyc } from '@/lib/admin/lists/sql';
import { indiaDate } from '@/lib/time/india-date';

export const dynamic = 'force-dynamic';

const COMMITTED = `(SELECT COALESCE(SUM(lc.commitment_amount_paise), 0)::bigint FROM lender_commitments lc WHERE lc.lender_id = p.id AND lc.status = 'COMMITTED')`;

const LIST: ListSpec = {
  meta: LISTS.lenders,
  select: `p.id, p.participant_type, p.email, p.status AS participant_status, p.registered_at,
           ${CUSTOMER_NAME} AS full_name, i.pan_masked,
           COALESCE(lp.declared_outside_p2p_exposure_paise, 0)::bigint AS outside_exposure_paise,
           COALESCE(lp.has_valid_ca_net_worth_cert, FALSE) AS has_valid_ca_cert,
           COALESCE(lp.ca_cert_verification_status, 'UNVERIFIED') AS ca_cert_verification_status,
           k.status AS kyc_status, ${COMMITTED} AS committed_paise,
           (SELECT COUNT(*)::int FROM p2p_loan_agreement_lender_participations part WHERE part.lender_id = p.id) AS participations_count,
           (SELECT COUNT(*)::int FROM compliance_cases cc WHERE cc.participant_id = p.id AND cc.status NOT IN ('CHECKER_APPROVED','REJECTED','CLOSED')) AS compliance_flags_count`,
  from: `participants p ${customerJoins('p.id')} LEFT JOIN lender_profiles lp ON lp.participant_id = p.id ${latestKyc()}`,
  where: `p.participant_type IN ('INDIVIDUAL_LENDER', 'INSTITUTIONAL_LENDER')`,
  search: ['p.email', 'p.id', CUSTOMER_NAME],
  filters: { status: 'p.status', kyc: kycStateFilter, caStatus: `COALESCE(lp.ca_cert_verification_status, 'UNVERIFIED')` },
  date: { sql: 'p.registered_at', type: 'timestamp' },
  sorts: { joined: 'p.registered_at', name: `lower(${CUSTOMER_NAME})`, committed: COMMITTED },
  tie: 'p.id',
  map: (rows) => rows.map((r) => ({
    participantId: String(r.id),
    participantType: r.participant_type,
    fullName: r.full_name || `Lender #${r.id}`,
    email: r.email,
    panMasked: r.pan_masked || 'UNVERIFIED',
    participantStatus: r.participant_status,
    kycStatus: r.kyc_status || 'REGISTRATION_STARTED',
    hasValidCaCert: Boolean(r.has_valid_ca_cert),
    caCertVerificationStatus: r.ca_cert_verification_status,
    outsideExposurePaise: String(r.outside_exposure_paise || '0'),
    committedPaise: String(r.committed_paise || '0'),
    participationsCount: Number(r.participations_count || 0),
    complianceFlagsCount: Number(r.compliance_flags_count || 0),
    registeredAt: r.registered_at,
  })),
  csv: [
    ['Customer number', (r) => r.participantId], ['Name', (r) => r.fullName], ['Email', (r) => r.email], ['PAN (masked)', (r) => r.panMasked],
    ['Account', (r) => r.participantStatus], ['Identity check', (r) => r.kycStatus], ['Net-worth certificate', (r) => r.caCertVerificationStatus],
    ['Committed (rupees)', (r) => csvRupees(r.committedPaise)], ['Declared on other platforms (rupees)', (r) => csvRupees(r.outsideExposurePaise)],
    ['Loans joined', (r) => r.participationsCount], ['Open compliance cases', (r) => r.complianceFlagsCount], ['Joined', (r) => indiaDate(r.registeredAt)],
  ],
};

/** Everyone else gets the same list, with sanctions cases left out of the count. */
const WITHOUT_SANCTIONS: ListSpec = { ...LIST, select: LIST.select.replace('cc.participant_id = p.id', "cc.participant_id = p.id AND cc.case_type <> 'SANCTIONS_POTENTIAL_MATCH'") };

export async function GET(req: NextRequest) {
  try {
    const auth = await AdminRbacService.authorize(req, 'VIEW_LENDERS');
    const db = await PostgresConnectionManager.getClient();
    return await listResponse({ req, auth, db, spec: seesSanctionsCases(auth.role) ? LIST : WITHOUT_SANCTIONS, json: (list) => ({ lenders: list.rows }) });
  } catch (err: any) {
    return AdminRbacService.handleError(err);
  }
}
