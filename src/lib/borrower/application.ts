// =============================================================================
// Borrower Loan Origination Service
// Manages loan application drafts, validations, submission, and status tracking
// All monetary values are strictly represented in 64-bit integer PAISE (BIGINT)
// =============================================================================

import { loadIncomeState } from '../income/income-state';
import { assertNewBusinessAllowed } from '@/lib/compliance/account-blocks';
import { PostgresConnectionManager } from '../../db/client';

export interface CreateApplicationParams {
  borrowerId: bigint;
  productId: string;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  loanPurpose: string;
}

export interface ApplicationRecord {
  id: bigint;
  borrowerId: bigint;
  productId: string;
  requestedAmountPaise: bigint;
  requestedTenureMonths: number;
  loanPurpose: string;
  status: 'DRAFT' | 'SUBMITTED' | 'IN_UNDERWRITING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';
  underwrittenAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export class BorrowerApplicationService {
  /**
   * Statutory Aggregate Cap for P2P Borrower across all platforms: Max ₹10,00,000 (100,000,000 paise)
   * (RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 27)
   */
  public static readonly STATUTORY_MAX_BORROWER_CAP_PAISE = 100000000n;

  /**
   * Maximum Permissible P2P Tenure: 36 Months
   * (RBI Master Direction – NBFC-P2P Directions, 2025 (RBI/DOR/2025-26/370) Paragraph 29)
   */
  public static readonly MAX_PERMISSIBLE_TENURE_MONTHS = 36;

  /**
   * Creates a new loan application in DRAFT status
   */
  public static async createDraftApplication(
    params: CreateApplicationParams,
    db?: any
  ): Promise<ApplicationRecord> {
    const client = db || (await PostgresConnectionManager.getClient());

    // 1. Validate Statutory Aggregate Borrower Cap (Max ₹10,00,000)
    if (params.requestedAmountPaise <= 0n) {
      throw new Error('Requested loan amount must be greater than zero');
    }
    if (params.requestedAmountPaise > this.STATUTORY_MAX_BORROWER_CAP_PAISE) {
      throw new Error(
        `Statutory Cap Breach: RBI NBFC-P2P Directions cap aggregate borrower exposure across all P2P platforms at ₹10,00,000 (${this.STATUTORY_MAX_BORROWER_CAP_PAISE} paise). Requested: ${params.requestedAmountPaise} paise.`
      );
    }

    await assertNewBusinessAllowed(client, { participantId: params.borrowerId });

    // 2. Validate Tenure
    if (params.requestedTenureMonths <= 0 || params.requestedTenureMonths > this.MAX_PERMISSIBLE_TENURE_MONTHS) {
      throw new Error(`Permissible tenure is 1 to 36 months. Requested: ${params.requestedTenureMonths}`);
    }

    // 3. Verify Borrower Profile Exists
    const profileRes = await client.query(
      `SELECT participant_id FROM borrower_profiles WHERE participant_id = $1;`,
      [params.borrowerId.toString()]
    );
    if (profileRes.rows.length === 0) {
      throw new Error(`Borrower profile not found for participant ID ${params.borrowerId}. Complete profile first.`);
    }

    // 4. Verify Product Exists & Is Active
    const prodRes = await client.query(
      `SELECT id, is_active FROM loan_products WHERE id = $1;`,
      [params.productId]
    );
    if (prodRes.rows.length === 0 || !prodRes.rows[0].is_active) {
      throw new Error(`Loan product '${params.productId}' is not available or active.`);
    }

    // 5. Insert DRAFT Application
    const insertRes = await client.query(
      `INSERT INTO loan_applications (
        borrower_id, product_id, requested_amount_paise, requested_tenure_months, loan_purpose, status
      ) VALUES ($1, $2, $3, $4, $5, 'DRAFT')
      RETURNING *;`,
      [
        params.borrowerId.toString(),
        params.productId,
        params.requestedAmountPaise.toString(),
        params.requestedTenureMonths,
        params.loanPurpose.trim(),
      ]
    );

    const row = insertRes.rows[0];
    return this.mapRowToApplication(row);
  }

  /**
   * Updates an existing DRAFT application
   */
  public static async updateApplicationDraft(
    applicationId: bigint,
    borrowerId: bigint,
    updates: Partial<{ requestedAmountPaise: bigint; requestedTenureMonths: number; loanPurpose: string }>,
    db?: any
  ): Promise<ApplicationRecord> {
    const client = db || (await PostgresConnectionManager.getClient());

    // Verify ownership and DRAFT status
    const existing = await client.query(
      `SELECT * FROM loan_applications WHERE id = $1;`,
      [applicationId.toString()]
    );
    if (existing.rows.length === 0) {
      throw new Error(`Loan application ${applicationId} not found`);
    }

    const app = existing.rows[0];
    if (BigInt(app.borrower_id) !== borrowerId) {
      throw new Error('Unauthorized: Application does not belong to this borrower');
    }
    if (app.status !== 'DRAFT') {
      throw new Error(`Cannot update application in '${app.status}' status. Only DRAFT applications can be modified.`);
    }

    const newAmount = updates.requestedAmountPaise ?? BigInt(app.requested_amount_paise);
    const newTenure = updates.requestedTenureMonths ?? app.requested_tenure_months;
    const newPurpose = updates.loanPurpose ? updates.loanPurpose.trim() : app.loan_purpose;

    if (newAmount > this.STATUTORY_MAX_BORROWER_CAP_PAISE) {
      throw new Error(`Requested amount exceeds statutory aggregate borrower ₹10,00,000 cap`);
    }
    if (newTenure <= 0 || newTenure > this.MAX_PERMISSIBLE_TENURE_MONTHS) {
      throw new Error(`Tenure must be between 1 and 36 months`);
    }

    const updateRes = await client.query(
      `UPDATE loan_applications 
       SET requested_amount_paise = $1, requested_tenure_months = $2, loan_purpose = $3, updated_at = CURRENT_TIMESTAMP
       WHERE id = $4
       RETURNING *;`,
      [newAmount.toString(), newTenure, newPurpose, applicationId.toString()]
    );

    return this.mapRowToApplication(updateRes.rows[0]);
  }

  /**
   * Submits a completed draft application for underwriting evaluation
   */
  public static async submitApplication(
    applicationId: bigint,
    borrowerId: bigint,
    consentAccepted: boolean,
    db?: any
  ): Promise<ApplicationRecord> {
    const client = db || (await PostgresConnectionManager.getClient());

    if (!consentAccepted) {
      throw new Error('Mandatory applicant consent and terms declaration must be affirmatively accepted');
    }

    // Verify ownership and DRAFT status
    const existing = await client.query(
      `SELECT a.*, b.employment_type
       FROM loan_applications a
       JOIN borrower_profiles b ON b.participant_id = a.borrower_id
       WHERE a.id = $1;`,
      [applicationId.toString()]
    );
    if (existing.rows.length === 0) {
      throw new Error(`Loan application ${applicationId} not found`);
    }

    const app = existing.rows[0];
    if (BigInt(app.borrower_id) !== borrowerId) {
      throw new Error('Unauthorized: Application does not belong to this borrower');
    }
    if (app.status !== 'DRAFT') {
      throw new Error(`Application already in '${app.status}' status`);
    }

    // Income must be on file. Whether staff have checked it is decided at review, not here (Phase 90).
    const income = await loadIncomeState(client, borrowerId);
    if (!income || (income.verifiedPaise ?? income.declaredPaise ?? 0n) <= 0n) {
      throw new Error('Add your monthly income to your profile before you submit the application.');
    }

    // Transition to SUBMITTED
    const updateRes = await client.query(
      `UPDATE loan_applications 
       SET status = 'SUBMITTED', updated_at = CURRENT_TIMESTAMP
       WHERE id = $1
       RETURNING *;`,
      [applicationId.toString()]
    );

    // Record notification
    await client.query(
      `INSERT INTO in_app_notifications (recipient_id, title, message, category, action_url)
       VALUES ($1, 'Application Submitted', 'Your loan application #' || $2 || ' has been submitted for underwriting.', 'APPLICATION', '/borrower/applications/' || $2);`,
      [borrowerId.toString(), applicationId.toString()]
    );

    return this.mapRowToApplication(updateRes.rows[0]);
  }

  /**
   * Fetches applications for a specific borrower
   */
  public static async getBorrowerApplications(borrowerId: bigint, db?: any): Promise<ApplicationRecord[]> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT * FROM loan_applications WHERE borrower_id = $1 ORDER BY id DESC;`,
      [borrowerId.toString()]
    );
    return res.rows.map((r: any) => this.mapRowToApplication(r));
  }

  /**
   * Fetches a single application by ID
   */
  public static async getApplicationById(applicationId: bigint, db?: any): Promise<ApplicationRecord | null> {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT * FROM loan_applications WHERE id = $1;`,
      [applicationId.toString()]
    );
    if (res.rows.length === 0) return null;
    return this.mapRowToApplication(res.rows[0]);
  }

  private static mapRowToApplication(row: any): ApplicationRecord {
    return {
      id: BigInt(row.id),
      borrowerId: BigInt(row.borrower_id),
      productId: row.product_id,
      requestedAmountPaise: BigInt(row.requested_amount_paise),
      requestedTenureMonths: row.requested_tenure_months,
      loanPurpose: row.loan_purpose,
      status: row.status,
      underwrittenAt: row.underwritten_at ? new Date(row.underwritten_at).toISOString() : null,
      createdAt: new Date(row.created_at).toISOString(),
      updatedAt: new Date(row.updated_at).toISOString(),
    };
  }
}
