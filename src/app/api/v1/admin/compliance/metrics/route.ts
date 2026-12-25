import { NextRequest, NextResponse } from 'next/server';
import { RBACGuard } from '@/lib/auth/rbac';
import { seesSanctionsCases } from '@/lib/compliance/maker-checker';
import { PostgresConnectionManager } from '@/db/client';
import { RegulatoryExecutionGate } from '@/lib/safety/regulatory-gate';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = await RBACGuard.extractAuthVerified(req);
    // Ensure caller is authorized operations/compliance personnel
    if (!auth.isOperations && !auth.isCompliance) {
      throw new Error("Access Denied: Only compliance or operational administrators can view compliance metrics.");
    }

    // Phase 98: whether anyone matches a sanctions list, even as a count, is for administrators and compliance only.
    const seesMatches = seesSanctionsCases(auth.role);
    const db = await PostgresConnectionManager.getClient();

    const [appStats, caseStats, screeningStats, grievanceStats, consentStats] = await Promise.all([
      db.query(`
        SELECT 
          COUNT(*) AS total_applications,
          COUNT(*) FILTER (WHERE status = 'KYC_VERIFIED') AS kyc_verified,
          COUNT(*) FILTER (WHERE status IN ('KYC_PENDING', 'KYC_IN_PROGRESS', 'KYC_REVIEW_REQUIRED')) AS kyc_pending,
          COUNT(*) FILTER (WHERE status = 'KYC_REJECTED') AS kyc_rejected,
          COUNT(*) FILTER (WHERE status IN ('EDD_PENDING', 'EDD_IN_PROGRESS')) AS edd_cases
        FROM customer_onboarding_applications;
      `),
      db.query(`
        SELECT 
          COUNT(*) AS total_cases,
          COUNT(*) FILTER (WHERE status = 'OPEN') AS open_cases,
          COUNT(*) FILTER (WHERE status = 'ASSIGNED') AS assigned_cases,
          COUNT(*) FILTER (WHERE status = 'MAKER_RECOMMENDED') AS awaiting_checker,
          COUNT(*) FILTER (WHERE status = 'CHECKER_APPROVED') AS approved_cases,
          COUNT(*) FILTER (WHERE priority = 'CRITICAL' OR priority = 'HIGH') AS high_priority_cases
        FROM compliance_cases ${seesMatches ? '' : `WHERE case_type <> 'SANCTIONS_POTENTIAL_MATCH'`};
      `),
      db.query(`
        SELECT 
          COUNT(*) AS total_screenings,
          COUNT(*) FILTER (WHERE match_status = 'POTENTIAL_MATCH') AS potential_matches,
          COUNT(*) FILTER (WHERE match_status = 'CONFIRMED_MATCH') AS confirmed_matches,
          COUNT(*) FILTER (WHERE screening_type = 'PEP' AND match_status != 'NO_MATCH') AS pep_matches
        FROM aml_screening_requests;
      `),
      db.query(`
        SELECT 
          COUNT(*) AS total_grievances,
          COUNT(*) FILTER (WHERE status IN ('SUBMITTED', 'ACKNOWLEDGED', 'IN_INVESTIGATION')) AS open_grievances,
          COUNT(*) FILTER (WHERE status = 'RESOLVED') AS resolved_grievances
        FROM grievance_tickets;
      `),
      db.query(`
        SELECT 
          COUNT(DISTINCT participant_id) AS total_consenting_participants,
          COUNT(*) FILTER (WHERE status = 'GRANTED') AS total_active_consents,
          COUNT(*) FILTER (WHERE status = 'WITHDRAWN') AS total_withdrawn_consents
        FROM customer_consent_records;
      `),
    ]);

    const gateStatus = RegulatoryExecutionGate.getGateStatus();

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      onboarding: appStats.rows[0],
      complianceCases: caseStats.rows[0],
      amlScreening: seesMatches ? screeningStats.rows[0] : { total_screenings: screeningStats.rows[0].total_screenings },
      grievances: grievanceStats.rows[0],
      consents: consentStats.rows[0],
      regulatoryGate: gateStatus,
    });
  } catch (err: any) {
    return RBACGuard.handleAuthError(err);
  }
}
