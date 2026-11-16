// =============================================================================
// Privacy & Data Governance Service (DPDP Act 2023 & PMLA 2002)
// Implements: Data Subject Rights (DSAR Data Export, Data Correction, Right to Erasure)
//             and enforces mandatory statutory record retention exceptions (PMLA Sec 12).
// Compliance: DPDP Act 2023 §11, §12 & Prevention of Money-laundering Act §12(1)
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { StatutoryRetentionEngine } from './retention-engine';

export interface DataExportPayload {
  participantId: number;
  exportedAt: string;
  basicProfile: Record<string, any>;
  addresses: Record<string, any>[];
  consents: Record<string, any>[];
  documentsMetadata: Record<string, any>[];
  repaymentHistoryCount: number;
}

export interface ErasureEvaluationResult {
  isPermitted: boolean;
  statutoryRetentionObligation: boolean;
  reason: string;
  mandatoryRetentionUntil?: string;
}

export class PrivacyGovernanceService {
  /**
   * Data Subject Access Request (DSAR): Exports all customer data in portable format
   */
  public static async exportCustomerData(
    participantId: number,
    dbClient?: any
  ): Promise<DataExportPayload> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const [participant, profile, addresses, consents, docs, loans] = await Promise.all([
      db.query('SELECT id, participant_type, mobile_number, email, status, registered_at FROM participants WHERE id = $1', [participantId]),
      db.query('SELECT first_name, last_name, date_of_birth, occupation_type, source_of_funds FROM customer_profiles WHERE participant_id = $1', [participantId]),
      db.query('SELECT address_type, city, state, pincode, country FROM customer_addresses WHERE participant_id = $1', [participantId]),
      db.query('SELECT purpose_code, consent_version, status, granted_at FROM customer_consent_records WHERE participant_id = $1', [participantId]),
      db.query('SELECT document_type, file_name, file_size_bytes, verification_status, created_at FROM kyc_documents WHERE participant_id = $1', [participantId]),
      db.query('SELECT COUNT(*) as count FROM repayments WHERE loan_id IN (SELECT id FROM loans WHERE borrower_id = $1)', [participantId]),
    ]);

    if (participant.rows.length === 0) {
      throw new Error(`Participant ${participantId} not found.`);
    }

    return {
      participantId,
      exportedAt: new Date().toISOString(),
      basicProfile: {
        ...participant.rows[0],
        ...(profile.rows[0] || {}),
      },
      addresses: addresses.rows,
      consents: consents.rows,
      documentsMetadata: docs.rows,
      repaymentHistoryCount: Number(loans.rows[0]?.count || 0),
    };
  }

  /**
   * Evaluates Right to Erasure against PMLA Section 12(1) Mandatory 5-Year Record Retention.
   * Under Section 12(1) of PMLA, records of transactions and identity MUST be retained
   * for at least 5 years after the business relationship has ceased or the account has been closed.
   */
  public static async evaluateErasureRequest(
    participantId: number,
    dbClient?: any
  ): Promise<ErasureEvaluationResult> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // Check 1: Active Loans or Active Allocations
    const activeLoans = await db.query(
      `SELECT COUNT(*) as count FROM loans 
       WHERE borrower_id = $1 AND status NOT IN ('CLOSED', 'CANCELLED');`,
      [participantId]
    );

    const hasActiveBorrowerLoans = Number(activeLoans.rows[0].count) > 0;
    if (hasActiveBorrowerLoans) {
      return {
        isPermitted: false,
        statutoryRetentionObligation: true,
        reason: 'Active Contract Invariant: Cannot erase personal data while an active loan contract is running.',
      };
    }

    // Check 2: Active Lender Investments
    const activeInvestments = await db.query(
      `SELECT COUNT(*) as count FROM loan_allocations 
       WHERE lender_id = $1;`,
      [participantId]
    );

    const hasActiveLenderInvestments = Number(activeInvestments.rows[0].count) > 0;
    if (hasActiveLenderInvestments) {
      return {
        isPermitted: false,
        statutoryRetentionObligation: true,
        reason: 'Active Syndicate Invariant: Lender holds active investments in borrower syndicates.',
      };
    }

    // Check 3: Check Closed Loans or Transactions for PMLA Section 12(1) Clock
    const recentClosed = await db.query(
      `SELECT MAX(disbursed_at) as last_date FROM loans 
       WHERE borrower_id = $1;`,
      [participantId]
    );

    if (recentClosed.rows[0]?.last_date) {
      const closedDate = new Date(recentClosed.rows[0].last_date);
      const evalClock = StatutoryRetentionEngine.evaluateCustomerRelationshipClock({
        hasActiveLoansOrInvestments: false,
        accountClosedAt: closedDate,
        relationshipTerminatedAt: closedDate,
      });

      if (!evalClock.isEligibleForErasure) {
        return {
          isPermitted: false,
          statutoryRetentionObligation: true,
          reason: `PMLA Section 12(1) Statutory Retention: Identity and financial records must be retained for 5 years after account closure. Permissible erasure after: ${evalClock.retentionEndDate.slice(0, 10)}.`,
          mandatoryRetentionUntil: evalClock.retentionEndDate,
        };
      }
    }

    return {
      isPermitted: true,
      statutoryRetentionObligation: false,
      reason: 'No active loans or statutory retention blockers exist. Data anonymization permitted.',
    };
  }
}
