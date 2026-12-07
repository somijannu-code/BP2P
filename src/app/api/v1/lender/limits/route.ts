// =============================================================================
// Bankscart Lender Statutory Limits & Headroom API Route
// GET /api/v1/lender/limits -> Fetch RBI P2P exposure limits, utilization & headroom
// Phase 20: Lender Portal Modernization
// Regulatory Baseline: RBI NBFC-P2P Master Directions 2025 Paragraphs 26, 27, 28
//   - Paragraph 26: ₹50,00,000 aggregate lender cap (₹10,00,000 without CA Net-Worth Cert)
//   - Paragraph 28: ₹50,000 single lender-to-same-borrower cap across all platforms
// =============================================================================

import { NextRequest, NextResponse } from 'next/server';
import { LenderAuthHelper } from '@/lib/lender/lender-auth';
import { PostgresConnectionManager } from '@/db/client';
import { LenderExposureService } from '@/lib/lender-commitment/exposure-service';
import { STATUTORY_LIMITS } from '@/lib/lender-commitment/types';

export const dynamic = 'force-dynamic';

function serializeWithBigInt(data: any): any {
  return JSON.parse(
    JSON.stringify(data, (_, value) => (typeof value === 'bigint' ? value.toString() : value))
  );
}

export async function GET(req: NextRequest) {
  try {
    const ctx = await LenderAuthHelper.resolveLender(req);
    const db = await PostgresConnectionManager.getClient();

    // CA verification metadata. (The legacy standing "escrow float" wallet is not used: under RBI's
    // T+1 rule lender money is held only per loan, as pay-ins — see pendingPayins below.)
    const profRes = await db.query<any>(
      `SELECT ca_cert_document_id, ca_cert_verified_at,
              ca_cert_expiry_date, ca_cert_verification_status, ca_udin, ca_certified_net_worth_paise
       FROM lender_profiles
       WHERE participant_id = $1;`,
      [ctx.lenderId.toString()]
    );
    const prof = profRes.rows[0] || {};
    const payinRes = await db.query<any>(
      `SELECT COALESCE(SUM(amount_paise) FILTER (WHERE status = 'AWAITING_FUNDS'), 0) AS awaiting,
              COALESCE(SUM(amount_paise) FILTER (WHERE status = 'RECEIVED'), 0) AS in_escrow
         FROM p2p_lender_payins WHERE lender_id = $1;`,
      [ctx.lenderId.toString()]
    );

    // Delegate canonical statutory exposure computation (enforces Phase 22.1 Maker-Checker Fail-Safe)
    const exposure = await LenderExposureService.calculateLenderExposure(
      ctx.lenderId,
      BigInt(ctx.authUserId),
      0n,
      undefined,
      db
    );

    // Fetch CA Net-Worth Certification audit cases for status visibility
    const casesRes = await db.query<any>(
      `SELECT id, case_uuid, ca_membership_number, ca_udin, ca_certified_net_worth_paise,
              ca_cert_issue_date, ca_cert_expiry_date, status, decision_reason, created_at
       FROM ca_certification_verification_cases
       WHERE lender_id = $1
       ORDER BY created_at DESC
       LIMIT 10;`,
      [ctx.lenderId.toString()]
    );

    const singleBorrowerCapPaise = STATUTORY_LIMITS.MAX_SINGLE_BORROWER_PAISE; // ₹50,000 (Para 28)
    const statutoryCapPaise = exposure.applicableCapPaise; // ₹10L uncertified, ₹50L with Maker-Checker CA cert
    const totalUtilizedPaise = exposure.totalCurrentP2pExposurePaise;
    const remainingHeadroomPaise = exposure.remainingExposureHeadroomPaise;
    const utilizationPercentage =
      statutoryCapPaise > 0n
        ? Number((totalUtilizedPaise * 10000n) / statutoryCapPaise) / 100
        : 0;

    return NextResponse.json(
      serializeWithBigInt({
        success: true,
        limits: {
          singleBorrowerCapPaise: singleBorrowerCapPaise.toString(),
          statutoryAggregateCapPaise: statutoryCapPaise.toString(),
          uncertifiedCapPaise: STATUTORY_LIMITS.LENDER_CA_NET_WORTH_THRESHOLD_PAISE.toString(),
          maxCertifiedCapPaise: STATUTORY_LIMITS.MAX_LENDER_AGGREGATE_PAISE.toString(),
          hasCaNetWorthCert: exposure.hasValidCaNetWorthCert,
          caVerificationStatus: prof.ca_cert_verification_status || 'UNVERIFIED',
          caCertDocumentId: prof.ca_cert_document_id || null,
          caCertVerifiedAt: prof.ca_cert_verified_at || null,
          caCertExpiryDate: prof.ca_cert_expiry_date || null,
          caUdin: exposure.caUdin || prof.ca_udin || null,
          caCases: casesRes.rows,
          utilization: {
            activePlatformPaise: exposure.onPlatformActiveInvestmentsPaise.toString(),
            inFlightCommitmentsPaise: exposure.onPlatformActiveCommitmentsPaise.toString(),
            declaredOutsideP2pExposurePaise: exposure.declaredOutsideP2pExposurePaise.toString(),
            totalUtilizedPaise: totalUtilizedPaise.toString(),
            remainingHeadroomPaise: remainingHeadroomPaise.toString(),
            utilizationPercentage,
          },
          pendingPayins: {
            awaitingPaymentPaise: String(payinRes.rows[0]?.awaiting ?? '0'),
            heldInLendersEscrowPaise: String(payinRes.rows[0]?.in_escrow ?? '0'),
          },
          regulatoryReferences: {
            singleBorrowerRule:
              'RBI NBFC-P2P Master Directions 2025 Paragraph 28 (Max ₹50,000 per borrower across all P2P platforms)',
            aggregateExposureRule:
              'RBI NBFC-P2P Master Directions 2025 Paragraph 26 (Max ₹10,00,000 aggregate across all P2P platforms without verified CA Net Worth Certificate; up to ₹50,00,000 with Maker-Checker verified practicing CA Net Worth Certificate certifying minimum net worth of ₹50,00,000)',
            caNetWorthRequirement:
              'Practicing CA Net Worth Certificate with valid UDIN certifying minimum net worth of ₹50,00,000 is mandatory for aggregate exposure above ₹10,00,000, subject to Operations Maker-Checker approval.',
          },
          regulatoryApprovalBoundary: {
            configSource: 'STATUTORY_LIMITS (canonical RBI NBFC-P2P policy configuration)',
            formalComplianceApprovalStatus: 'PENDING_FORMAL_LEGAL_AND_RBI_COR_APPROVAL',
            notice:
              'Exposure limits reflect canonical platform configuration pending formal Legal/Compliance sign-off and live RBI NBFC-P2P Certificate of Registration (CoR). Software verification confirms rule enforcement of configured constants and does not establish legal or regulatory approval.',
          },
        },
      })
    );
  } catch (err: any) {
    return LenderAuthHelper.handleError(err);
  }
}
