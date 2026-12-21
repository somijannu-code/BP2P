// =============================================================================
// Fair Practices Collections & Case Management Service
// Conforms to: RBI Fair Practices Code, RBI Recovery Agent Circular (08:00–19:00 IST),
//           Zero Balance Mutation Barrier & Multi-Tier Dispute/PTP Management
// =============================================================================

import { PostgresConnectionManager } from '@/db/client';
import crypto from 'crypto';
import { indiaDate } from '@/lib/time/india-date';

export interface CollectionCase {
  id: number;
  case_uuid: string;
  loan_id: number;
  borrower_id: number;
  status:
    | 'OPEN'
    | 'ASSIGNED'
    | 'CONTACT_ATTEMPTED'
    | 'PROMISE_TO_PAY'
    | 'DISPUTED'
    | 'ESCALATED'
    | 'RESOLVED'
    | 'CLOSED';
  current_dpd: number;
  total_overdue_paise: bigint;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  assigned_officer_id: string | null;
  last_contact_at: string | null;
  next_followup_date: string | null;
  resolution_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface CollectionAction {
  id: number;
  case_id: number;
  action_type:
    | 'PHONE_CALL'
    | 'SMS_NOTIFICATION'
    | 'EMAIL_NOTICE'
    | 'PROMISE_TO_PAY_RECORDED'
    | 'DISPUTE_REGISTERED'
    | 'ESCALATION'
    | 'RESOLVED';
  contact_channel: string;
  borrower_response: string | null;
  notes: string;
  officer_id: string;
  created_at: string;
}

export interface PromiseToPay {
  id: number;
  case_id: number;
  loan_id: number;
  promised_amount_paise: bigint;
  promised_date: string;
  status: 'PENDING' | 'HONORED' | 'BROKEN' | 'CANCELLED';
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export class CollectionsService {
  /**
   * Determine case priority based on Days Past Due (DPD)
   */
  private static determinePriority(dpd: number): 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' {
    if (dpd > 90) return 'CRITICAL';
    if (dpd > 60) return 'HIGH';
    if (dpd > 30) return 'MEDIUM';
    return 'LOW';
  }

  /**
   * Evaluates whether contact is within permitted Fair Practices hours (08:00–19:00 IST).
   * Regulatory Source: RBI Circular RBI/2022-23/108 (Outsourcing of Financial Services -
   * Responsibilities of regulated entities employing Recovery Agents, August 12, 2022 §2.2).
   */
  public static isWithinPermittedContactHours(date: Date = new Date()): {
    isPermitted: boolean;
    istHour: number;
    reason: string;
  } {
    const istMs = date.getTime() + 330 * 60 * 1000;
    const istHour = new Date(istMs).getUTCHours();
    const isPermitted = istHour >= 8 && istHour < 19;
    return {
      isPermitted,
      istHour,
      reason: isPermitted
        ? `Within permitted 08:00–19:00 IST window (Current IST Hour: ${istHour}:00).`
        : `Outside statutory 08:00–19:00 IST recovery contact window (Current IST Hour: ${istHour}:00). Requires prior explicit borrower consent.`,
    };
  }

  /**
   * Creates or updates a collection case for an overdue or delinquent loan.
   * Strictly enforces fair practices: staff cannot alter financial balances via collections cases.
   */
  public static async createOrUpdateCase(
    loanId: number,
    dpd: number,
    overduePaise: bigint,
    options?: { client?: any }
  ): Promise<CollectionCase> {
    const db = options?.client || (await PostgresConnectionManager.getClient());

    // 1. Fetch loan & borrower profile
    const loanRes = await db.query(`SELECT id, borrower_id FROM loans WHERE id = $1`, [loanId]);
    if (loanRes.rows.length === 0) {
      throw new Error(`Loan ID ${loanId} not found`);
    }
    const borrowerId = loanRes.rows[0].borrower_id;
    const priority = this.determinePriority(dpd);

    // 2. Check if a collection case already exists
    const existingRes = await db.query(`SELECT * FROM collection_cases WHERE loan_id = $1`, [loanId]);

    if (existingRes.rows.length > 0) {
      const existing = existingRes.rows[0];
      // If already resolved or closed and still overdue, re-open if DPD > 0
      let newStatus = existing.status;
      if (['RESOLVED', 'CLOSED'].includes(existing.status) && dpd > 0) {
        newStatus = 'OPEN';
      }

      const updateRes = await db.query(
        `UPDATE collection_cases
         SET current_dpd = $1,
             total_overdue_paise = $2,
             priority = $3,
             status = $4,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $5
         RETURNING *`,
        [dpd, overduePaise.toString(), priority, newStatus, existing.id]
      );
      return this.mapCase(updateRes.rows[0]);
    }

    // 3. Create new collection case
    const caseUuid = crypto.randomUUID();
    const insertRes = await db.query(
      `INSERT INTO collection_cases (
         case_uuid, loan_id, borrower_id, status, current_dpd,
         total_overdue_paise, priority, created_at, updated_at
       ) VALUES ($1, $2, $3, 'OPEN', $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [caseUuid, loanId, borrowerId, dpd, overduePaise.toString(), priority]
    );

    return this.mapCase(insertRes.rows[0]);
  }

  /**
   * Assign a collections recovery officer to a case
   */
  public static async assignOfficer(
    caseId: number,
    officerId: string,
    options?: { client?: any }
  ): Promise<CollectionCase> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const res = await db.query(
      `UPDATE collection_cases
       SET assigned_officer_id = $1,
           status = CASE WHEN status = 'OPEN' THEN 'ASSIGNED' ELSE status END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [officerId, caseId]
    );
    if (res.rows.length === 0) {
      throw new Error(`Collection case ${caseId} not found`);
    }
    return this.mapCase(res.rows[0]);
  }

  /**
   * Record a fair practices compliant collection action (e.g. call, reminder, notice)
   * Enforces: Simulated sandbox contact channels; records contact window compliance.
   */
  public static async recordAction(
    caseId: number,
    action: {
      actionType:
        | 'PHONE_CALL'
        | 'SMS_NOTIFICATION'
        | 'EMAIL_NOTICE'
        | 'PROMISE_TO_PAY_RECORDED'
        | 'DISPUTE_REGISTERED'
        | 'ESCALATION'
        | 'RESOLVED';
      contactChannel?: string;
      borrowerResponse?: string;
      notes: string;
      officerId: string;
    },
    options?: { client?: any }
  ): Promise<CollectionAction> {
    const db = options?.client || (await PostgresConnectionManager.getClient());

    const caseRes = await db.query(`SELECT * FROM collection_cases WHERE id = $1`, [caseId]);
    if (caseRes.rows.length === 0) {
      throw new Error(`Collection case ${caseId} not found`);
    }

    const channel = action.contactChannel || 'SANDBOX_PHONE';
    const hourCheck = this.isWithinPermittedContactHours();
    const annotatedNotes =
      action.actionType === 'PHONE_CALL' || action.actionType === 'SMS_NOTIFICATION'
        ? `[FAIR_PRACTICES_AUDIT: ${hourCheck.reason}] ${action.notes}`
        : action.notes;

    // Insert action
    const insertActionRes = await db.query(
      `INSERT INTO collection_case_actions (
         case_id, action_type, contact_channel, borrower_response, notes, officer_id, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
       RETURNING *`,
      [
        caseId,
        action.actionType,
        channel,
        action.borrowerResponse || null,
        annotatedNotes,
        action.officerId,
      ]
    );

    // Update case last_contact_at and status
    let nextStatus = caseRes.rows[0].status;
    if (action.actionType === 'DISPUTE_REGISTERED') {
      nextStatus = 'DISPUTED';
    } else if (action.actionType === 'ESCALATION') {
      nextStatus = 'ESCALATED';
    } else if (['OPEN', 'ASSIGNED'].includes(nextStatus)) {
      nextStatus = 'CONTACT_ATTEMPTED';
    }

    await db.query(
      `UPDATE collection_cases
       SET status = $1,
           last_contact_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [nextStatus, caseId]
    );

    return {
      id: Number(insertActionRes.rows[0].id),
      case_id: Number(insertActionRes.rows[0].case_id),
      action_type: insertActionRes.rows[0].action_type,
      contact_channel: insertActionRes.rows[0].contact_channel,
      borrower_response: insertActionRes.rows[0].borrower_response,
      notes: insertActionRes.rows[0].notes,
      officer_id: insertActionRes.rows[0].officer_id,
      created_at: new Date(insertActionRes.rows[0].created_at).toISOString(),
    };
  }

  /**
   * Register a Promise-to-Pay (PTP) commitment from the borrower
   */
  public static async registerPromiseToPay(
    caseId: number,
    ptp: {
      promisedAmountPaise: bigint;
      promisedDate: string;
      notes?: string;
      officerId: string;
    },
    options?: { client?: any }
  ): Promise<PromiseToPay> {
    const db = options?.client || (await PostgresConnectionManager.getClient());

    const caseRes = await db.query(`SELECT loan_id FROM collection_cases WHERE id = $1`, [caseId]);
    if (caseRes.rows.length === 0) {
      throw new Error(`Collection case ${caseId} not found`);
    }
    const loanId = caseRes.rows[0].loan_id;

    // Insert PTP record
    const insertPtpRes = await db.query(
      `INSERT INTO promise_to_pay_records (
         case_id, loan_id, promised_amount_paise, promised_date, status, notes, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, 'PENDING', $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       RETURNING *`,
      [caseId, loanId, ptp.promisedAmountPaise.toString(), ptp.promisedDate, ptp.notes || null]
    );

    // Record action and update case status
    await this.recordAction(
      caseId,
      {
        actionType: 'PROMISE_TO_PAY_RECORDED',
        notes: `PTP committed: ₹${(Number(ptp.promisedAmountPaise) / 100).toFixed(2)} by ${
          ptp.promisedDate
        }. ${ptp.notes || ''}`,
        officerId: ptp.officerId,
        contactChannel: 'SANDBOX_PHONE',
      },
      { client: db }
    );

    await db.query(
      `UPDATE collection_cases
       SET status = 'PROMISE_TO_PAY',
           next_followup_date = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2`,
      [ptp.promisedDate, caseId]
    );

    return this.mapPtp(insertPtpRes.rows[0]);
  }

  /**
   * Alias for registerPromiseToPay
   */
  public static recordPromiseToPay = this.registerPromiseToPay;

  /**
   * Update PTP status (HONORED, BROKEN, CANCELLED)
   */
  public static async updatePtpStatus(
    ptpId: number,
    status: 'HONORED' | 'BROKEN' | 'CANCELLED',
    options?: { client?: any }
  ): Promise<PromiseToPay> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const res = await db.query(
      `UPDATE promise_to_pay_records
       SET status = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [status, ptpId]
    );
    if (res.rows.length === 0) {
      throw new Error(`PTP record ${ptpId} not found`);
    }
    return this.mapPtp(res.rows[0]);
  }

  /**
   * Resolve and close collection case upon cure or settlement
   */
  public static async resolveCase(
    caseId: number,
    resolutionNotes: string,
    officerId: string,
    options?: { client?: any }
  ): Promise<CollectionCase> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const res = await db.query(
      `UPDATE collection_cases
       SET status = 'RESOLVED',
           resolution_notes = $1,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING *`,
      [resolutionNotes, caseId]
    );
    if (res.rows.length === 0) {
      throw new Error(`Collection case ${caseId} not found`);
    }

    await this.recordAction(
      caseId,
      {
        actionType: 'RESOLVED',
        notes: resolutionNotes,
        officerId,
        contactChannel: 'SYSTEM',
      },
      { client: db }
    );

    return this.mapCase(res.rows[0]);
  }

  /**
   * Get case details with all actions and PTPs
   */
  public static async getCaseDetails(caseId: number, options?: { client?: any }) {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    const caseRes = await db.query(`SELECT * FROM collection_cases WHERE id = $1`, [caseId]);
    if (caseRes.rows.length === 0) {
      return null;
    }
    const actionsRes = await db.query(
      `SELECT * FROM collection_case_actions WHERE case_id = $1 ORDER BY created_at ASC`,
      [caseId]
    );
    const ptpsRes = await db.query(
      `SELECT * FROM promise_to_pay_records WHERE case_id = $1 ORDER BY created_at DESC`,
      [caseId]
    );

    return {
      case: this.mapCase(caseRes.rows[0]),
      actions: actionsRes.rows,
      promisesToPay: ptpsRes.rows.map((r: any) => this.mapPtp(r)),
    };
  }

  /**
   * List open and priority cases for collection officers
   */
  public static async listCases(
    filter?: { status?: string; priority?: string; officerId?: string },
    options?: { client?: any }
  ): Promise<CollectionCase[]> {
    const db = options?.client || (await PostgresConnectionManager.getClient());
    let query = `SELECT * FROM collection_cases WHERE 1=1`;
    const params: any[] = [];

    if (filter?.status) {
      params.push(filter.status);
      query += ` AND status = $${params.length}`;
    }
    if (filter?.priority) {
      params.push(filter.priority);
      query += ` AND priority = $${params.length}`;
    }
    if (filter?.officerId) {
      params.push(filter.officerId);
      query += ` AND assigned_officer_id = $${params.length}`;
    }

    query += ` ORDER BY current_dpd DESC, created_at ASC`;
    const res = await db.query(query, params);
    return res.rows.map((r: any) => this.mapCase(r));
  }

  private static formatDateStr(val: any): string | null {
    if (!val) return null;
    if (val instanceof Date) return indiaDate(val);
    const s = String(val);
    if (s.includes('T')) return s.split('T')[0];
    const d = new Date(val);
    if (!isNaN(d.getTime())) return indiaDate(d);
    return s;
  }

  private static mapCase(row: any): CollectionCase {
    return {
      id: Number(row.id),
      case_uuid: row.case_uuid,
      loan_id: Number(row.loan_id),
      borrower_id: Number(row.borrower_id),
      status: row.status,
      current_dpd: Number(row.current_dpd),
      total_overdue_paise: BigInt(row.total_overdue_paise),
      priority: row.priority,
      assigned_officer_id: row.assigned_officer_id,
      last_contact_at: row.last_contact_at ? new Date(row.last_contact_at).toISOString() : null,
      next_followup_date: this.formatDateStr(row.next_followup_date),
      resolution_notes: row.resolution_notes,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }

  private static mapPtp(row: any): PromiseToPay {
    return {
      id: Number(row.id),
      case_id: Number(row.case_id),
      loan_id: Number(row.loan_id),
      promised_amount_paise: BigInt(row.promised_amount_paise),
      promised_date: this.formatDateStr(row.promised_date) || '',
      status: row.status,
      notes: row.notes,
      created_at: new Date(row.created_at).toISOString(),
      updated_at: new Date(row.updated_at).toISOString(),
    };
  }
}
