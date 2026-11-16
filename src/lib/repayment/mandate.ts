// =============================================================================
// eNACH / UPI Autopay Collection Mandate Service
// Conforms to: NPCI eNACH Rules & RBI Digital Lending Mandate Standards
// =============================================================================

import { DatabaseClient, PostgresConnectionManager } from '../../db/client';
import crypto from 'crypto';

export interface CreateMandateParams {
  borrowerId: bigint;
  loanId: bigint;
  mandateType: 'ENACH' | 'NACH_PHYSICAL' | 'UPI_AUTOPAY';
  bankAccountNumber: string;
  bankIfsc: string;
  maxAmountPaise: bigint;
  startDate?: string;
  endDate?: string;
}

export class MandateService {
  /**
   * Registers a new collection mandate draft for a borrower & loan
   */
  public static async registerMandate(params: CreateMandateParams, db?: DatabaseClient) {
    const client = db || (await PostgresConnectionManager.getClient());
    const mandateUuid = crypto.randomUUID();

    const today = new Date();
    const startDate = params.startDate || today.toISOString().split('T')[0];
    const end = new Date(today);
    end.setFullYear(today.getFullYear() + 5); // 5 year mandate window
    const endDate = params.endDate || end.toISOString().split('T')[0];

    const res = await client.query(
      `INSERT INTO collection_mandates (
        mandate_uuid, borrower_id, loan_id, mandate_type,
        bank_account_number, bank_ifsc, max_amount_paise,
        frequency, start_date, end_date, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'MONTHLY', $8, $9, 'PENDING_VERIFICATION')
      RETURNING *;`,
      [
        mandateUuid,
        params.borrowerId.toString(),
        params.loanId.toString(),
        params.mandateType,
        params.bankAccountNumber,
        params.bankIfsc,
        params.maxAmountPaise.toString(),
        startDate,
        endDate,
      ]
    );

    return res.rows[0];
  }

  /**
   * Activates mandate upon successful netbanking / debit card NPCI verification
   */
  public static async activateMandate(
    mandateUuid: string,
    umrn?: string,
    providerMandateId?: string,
    db?: DatabaseClient
  ) {
    const client = db || (await PostgresConnectionManager.getClient());
    const assignedUmrn = umrn || `UMRN${Date.now()}${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const assignedProviderId = providerMandateId || `MND_NPCI_${Date.now()}`;

    const res = await client.query(
      `UPDATE collection_mandates
       SET status = 'ACTIVE',
           umrn = $1,
           provider_mandate_id = $2,
           updated_at = CURRENT_TIMESTAMP
       WHERE mandate_uuid = $3
       RETURNING *;`,
      [assignedUmrn, assignedProviderId, mandateUuid]
    );

    if (res.rows.length === 0) {
      throw new Error(`Mandate UUID '${mandateUuid}' not found.`);
    }

    return res.rows[0];
  }

  /**
   * Fetches active mandate for a loan
   */
  public static async getActiveMandateForLoan(loanId: bigint, db?: DatabaseClient) {
    const client = db || (await PostgresConnectionManager.getClient());
    const res = await client.query(
      `SELECT * FROM collection_mandates
       WHERE loan_id = $1 AND status = 'ACTIVE'
       ORDER BY id DESC LIMIT 1;`,
      [loanId.toString()]
    );

    return res.rows[0] || null;
  }
}
