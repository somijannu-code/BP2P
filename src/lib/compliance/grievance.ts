// =============================================================================
// Customer Grievance Redressal Service (Remediated - Phase 7.1)
// Governing Statute: Paragraphs 51–53 of RBI NBFC-P2P Directions 2025 (RBI/DOR/2025-26/370)
//                    and Reserve Bank - Integrated Ombudsman Scheme, 2026 (RB-IOS 2026)
// Key Invariants:
//   - Statutory Resolution SLA: Maximum 1 Month (30 calendar days) under Paragraph 51
//   - Internal Acknowledgment SLA: 48 Hours (2 business days) as Board-approved internal target
//     (Explicitly distinguished: Internal policy target != RBI statutory deadline)
//   - GRO Coordinates: Configurable dependency (No fabricated officer details)
//   - Ombudsman Applicability: Explicit eligibility check per Paragraph 53
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../../db/client';
import { complaintsReady, moveComplaint, reopenComplaint } from './complaints';

export type GrievanceCategory =
  | 'KYC_ONBOARDING'
  | 'KYC_VERIFICATION'
  | 'ESCROW_DISBURSEMENT'
  | 'REPAYMENT_ALLOCATION'
  | 'COLLECTIONS_CONDUCT'
  | 'FRAUD_UNAUTHORIZED'
  | 'DATA_PRIVACY_DPDP'
  | 'OTHER'
  | 'DISPUTED_CHARGES'
  | 'UNAUTHORIZED_DISCLOSURE'
  | 'RECOVERY_HARASSMENT'
  | 'DATA_PRIVACY_REQUEST'
  // Phase 91 (migration 080)
  | 'LOAN_APPLICATION'
  | 'CREDIT_BUREAU'
  | 'TECHNICAL_SUPPORT';

/** Every category a complaint can have. The last three need migration 080; until then they are saved as OTHER. */
const NEW_CATEGORIES = ['LOAN_APPLICATION', 'CREDIT_BUREAU', 'TECHNICAL_SUPPORT'];
export const GRIEVANCE_CATEGORIES: readonly GrievanceCategory[] = [
  'REPAYMENT_ALLOCATION', 'ESCROW_DISBURSEMENT', 'KYC_VERIFICATION', 'KYC_ONBOARDING', 'COLLECTIONS_CONDUCT', 'RECOVERY_HARASSMENT', 'DISPUTED_CHARGES',
  'DATA_PRIVACY_DPDP', 'DATA_PRIVACY_REQUEST', 'UNAUTHORIZED_DISCLOSURE', 'FRAUD_UNAUTHORIZED', 'LOAN_APPLICATION', 'CREDIT_BUREAU', 'TECHNICAL_SUPPORT', 'OTHER',
];

export type GrievanceStatus =
  | 'SUBMITTED'
  | 'ACKNOWLEDGED'
  | 'IN_INVESTIGATION'
  | 'RESOLVED'
  | 'REOPENED'
  | 'ESCALATED_TO_GRO'
  | 'ESCALATED_TO_OMBUDSMAN'
  | 'CLOSED';

export interface GrievanceTicket {
  id: string;
  ticketNumber: string;
  participantId: number;
  category: GrievanceCategory;
  subject: string;
  description: string;
  status: GrievanceStatus;
  priority: 'NORMAL' | 'HIGH' | 'URGENT';
  groAssignedUserId: number | null;
  resolutionSummary: string | null;
  internalAckTargetDueAt: Date; // Internal Board policy target (48 hrs)
  statutoryResolutionDueAt: Date; // Statutory 1 month deadline (Paragraph 51)
  resolvedAt: Date | null;
  reopenedAt: Date | null;
  createdAt: Date;
}

export interface GrievanceOfficerGovernance {
  configStatus: 'CONFIGURED' | 'PENDING_BOARD_APPOINTMENT';
  officerName: string;
  designation: string;
  officeAddress: string;
  telephone: string;
  email: string;
  ombudsmanEligible: boolean;
  ombudsmanSchemeNotes: string;
}

export class GrievanceRedressalService {
  /**
   * Statutory maximum disposal deadline: Maximum of 1 Month from receipt (RBI Paragraph 51)
   */
  public static readonly STATUTORY_MAX_RESOLUTION_DAYS = 30;

  /**
   * Internal policy acknowledgment target: 48 Hours (Internal Board Policy Target, NOT an RBI statutory deadline)
   */
  public static readonly INTERNAL_POLICY_ACK_HOURS = 48;

  /**
   * Retrieves official Grievance Redressal Officer configuration
   */
  public static async getGovernanceConfig(dbClient?: any): Promise<GrievanceOfficerGovernance> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    try {
      const res = await db.query('SELECT * FROM grievance_governance_config WHERE id = 1');
      if (res.rows.length > 0 && res.rows[0].config_status === 'CONFIGURED') {
        const r = res.rows[0];
        return {
          configStatus: 'CONFIGURED',
          officerName: r.officer_name,
          designation: r.designation,
          officeAddress: r.office_address,
          telephone: r.telephone,
          email: r.email,
          ombudsmanEligible: Boolean(r.ombudsman_eligible),
          ombudsmanSchemeNotes: r.ombudsman_scheme_notes || '',
        };
      }
    } catch {
      // Fallback if table not yet migrated
    }

    return {
      configStatus: 'PENDING_BOARD_APPOINTMENT',
      officerName: 'Pending Formal Board Appointment upon NBFC-P2P CoR Grant',
      designation: 'Principal Grievance Redressal Officer (Designate)',
      officeAddress: 'Bankscart grievance office — address to be published on registration with the RBI',
      telephone: '+91-22-0000-0000 (Placeholder)',
      email: 'grievance.designate@lendenclub.internal',
      ombudsmanEligible: false,
      ombudsmanSchemeNotes:
        'Applicability of Reserve Bank - Integrated Ombudsman Scheme, 2026 (RB-IOS) is subject to ' +
        'RBI notification and formal grant of Certificate of Registration under Paragraph 53.',
    };
  }

  /**
   * Submits a formal customer grievance ticket
   */
  public static async submitTicket(
    params: {
      participantId: number;
      category: GrievanceCategory;
      subject: string;
      description: string;
      priority?: 'NORMAL' | 'HIGH' | 'URGENT';
    },
    dbClient?: any
  ): Promise<GrievanceTicket> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const category = NEW_CATEGORIES.includes(params.category) && !(await complaintsReady(db)) ? 'OTHER' : params.category;

    // Generate unique human-readable ticket number: GRV-YYYYMMDD-XXXXXXXX
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomHex = crypto.randomBytes(4).toString('hex').toUpperCase();
    const ticketNumber = `GRV-${dateStr}-${randomHex}`;

    const now = new Date();
    // 1. Internal Board Policy SLA: Acknowledgment within 48 Hours
    const internalAckDue = new Date(now.getTime() + this.INTERNAL_POLICY_ACK_HOURS * 3600 * 1000);

    // 2. Statutory Maximum SLA: 1 Month (30 calendar days) under RBI Directions 2025 Paragraph 51
    const statutoryResDue = new Date(now.getTime() + this.STATUTORY_MAX_RESOLUTION_DAYS * 24 * 3600 * 1000);

    const res = await db.query(
      `INSERT INTO grievance_tickets
       (ticket_number, participant_id, category, subject, description,
        status, priority, acknowledgment_due_at, resolution_due_at)
       VALUES ($1, $2, $3, $4, $5, 'SUBMITTED', COALESCE($6, 'NORMAL'), $7, $8)
       RETURNING *;`,
      [
        ticketNumber,
        params.participantId,
        category,
        params.subject,
        params.description,
        params.priority || 'NORMAL',
        internalAckDue.toISOString(),
        statutoryResDue.toISOString(),
      ]
    );

    return this.mapRow(res.rows[0]);
  }

  /**
   * Grievance Redressal Officer acknowledges and assigns ticket (Within internal 48-hr SLA)
   */
  public static async acknowledgeAndAssign(ticketId: string, groUserId: number, dbClient?: any): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const t = (await db.query('SELECT status FROM grievance_tickets WHERE id = $1', [ticketId])).rows[0];
    if (t?.status !== 'SUBMITTED') return;
    await moveComplaint(db, { ticketId, to: 'ACKNOWLEDGED', assignToSelf: true, actor: { userId: groUserId, role: 'GRO' } });
  }

  /**
   * Resolves a grievance ticket with documented evidence. Resolving again after a reopening records a new date.
   */
  public static async resolveTicket(ticketId: string, resolutionSummary: string, resolvedByUserId: number, dbClient?: any): Promise<void> {
    if (!resolutionSummary || resolutionSummary.trim().length < 10) {
      throw new Error("UNAUTHORIZED_CLOSURE: A detailed resolution summary (minimum 10 characters) is required.");
    }
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const t = (await db.query('SELECT gro_assigned_user_id FROM grievance_tickets WHERE id = $1', [ticketId])).rows[0];
    await moveComplaint(db, { ticketId, to: 'RESOLVED', resolutionSummary, assignToSelf: !t?.gro_assigned_user_id, anyOpenToResolved: true, actor: { userId: resolvedByUserId, role: 'GRO' } });
  }

  /**
   * Customer reopens a resolved complaint within 30 days (see complaints.ts: same ticket, clock and history kept)
   */
  public static async reopenTicket(ticketId: string, reopenReason: string, participantId: number, dbClient?: any): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    await reopenComplaint(db, { ticketId, reason: reopenReason, participantId, actor: { userId: null, role: 'BORROWER' } });
  }

  /**
   * Escalates to Principal GRO if unaddressed or complex
   */
  public static async escalateToGro(
    ticketId: string,
    escalationNote: string,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    await db.query(
      `UPDATE grievance_tickets
       SET status = 'ESCALATED_TO_GRO',
           priority = 'URGENT',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [ticketId]
    );
  }

  /**
   * Escalates to RBI Ombudsman only if entity is Ombudsman eligible (Paragraph 53)
   */
  public static async escalateToOmbudsman(
    ticketId: string,
    dbClient?: any
  ): Promise<{ escalated: boolean; reason: string }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const config = await this.getGovernanceConfig(db);

    if (!config.ombudsmanEligible) {
      return {
        escalated: false,
        reason:
          "INAPPLICABLE_OMBUDSMAN_ROUTE: The platform is currently operating in local testbed/sandbox mode " +
          "prior to formal RBI NBFC-P2P CoR grant and scheme notification under Paragraph 53. " +
          "Internal Principal GRO escalation remains available.",
      };
    }

    await db.query(
      `UPDATE grievance_tickets
       SET status = 'ESCALATED_TO_OMBUDSMAN',
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $1;`,
      [ticketId]
    );

    return {
      escalated: true,
      reason: "Ticket successfully escalated to RBI Integrated Ombudsman portal (cms.rbi.org.in).",
    };
  }

  private static mapRow(row: any): GrievanceTicket {
    return {
      id: row.id,
      ticketNumber: row.ticket_number,
      participantId: Number(row.participant_id),
      category: row.category,
      subject: row.subject,
      description: row.description,
      status: row.status,
      priority: row.priority,
      groAssignedUserId: row.gro_assigned_user_id ? Number(row.gro_assigned_user_id) : null,
      resolutionSummary: row.resolution_summary,
      internalAckTargetDueAt: new Date(row.acknowledgment_due_at),
      statutoryResolutionDueAt: new Date(row.resolution_due_at),
      resolvedAt: row.resolved_at ? new Date(row.resolved_at) : null,
      reopenedAt: row.reopened_at ? new Date(row.reopened_at) : null,
      createdAt: new Date(row.created_at),
    };
  }
}
