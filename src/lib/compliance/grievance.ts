// =============================================================================
// Customer Grievance Redressal Service
// Implements: Formal dispute & complaint management, ticket lifecycle,
//             48-hour acknowledgment, and 30-day statutory resolution clock.
// Compliance: RBI NBFC-P2P Directions 2025 §13 & Reserve Bank - Integrated Ombudsman Scheme
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type GrievanceCategory =
  | 'KYC_VERIFICATION'
  | 'UNAUTHORIZED_DISCLOSURE'
  | 'RECOVERY_HARASSMENT'
  | 'DISPUTED_CHARGES'
  | 'DATA_PRIVACY_REQUEST'
  | 'OTHER';

export type GrievanceStatus =
  | 'SUBMITTED'
  | 'ACKNOWLEDGED'
  | 'IN_INVESTIGATION'
  | 'RESOLVED'
  | 'ESCALATED_OMBUDSMAN'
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
  acknowledgmentDueAt: Date;
  resolutionDueAt: Date;
  resolvedAt: Date | null;
  createdAt: Date;
}

export class GrievanceRedressalService {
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

    // Generate unique human-readable ticket number: GRV-YYYYMMDD-XXXX
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomHex = Math.floor(1000 + Math.random() * 9000).toString();
    const ticketNumber = `GRV-${dateStr}-${randomHex}`;

    // Statutory deadlines: Acknowledgment within 48h (2 days); Resolution within 30 days
    const now = new Date();
    const ackDue = new Date(now.getTime() + 48 * 3600 * 1000);
    const resDue = new Date(now.getTime() + 30 * 24 * 3600 * 1000);

    const res = await db.query(
      `INSERT INTO grievance_tickets
       (ticket_number, participant_id, category, subject, description,
        status, priority, acknowledgment_due_at, resolution_due_at)
       VALUES ($1, $2, $3, $4, $5, 'SUBMITTED', COALESCE($6, 'NORMAL'), $7, $8)
       RETURNING *;`,
      [
        ticketNumber,
        params.participantId,
        params.category,
        params.subject,
        params.description,
        params.priority || 'NORMAL',
        ackDue.toISOString(),
        resDue.toISOString(),
      ]
    );

    return this.mapRow(res.rows[0]);
  }

  /**
   * Grievance Redressal Officer acknowledges and assigns ticket
   */
  public static async acknowledgeAndAssign(
    ticketId: string,
    groUserId: number,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    await db.query(
      `UPDATE grievance_tickets
       SET status = 'ACKNOWLEDGED', gro_assigned_user_id = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2;`,
      [groUserId, ticketId]
    );
  }

  /**
   * Resolves the grievance ticket with a detailed resolution summary
   */
  public static async resolveTicket(
    ticketId: string,
    resolutionSummary: string,
    groUserId: number,
    dbClient?: any
  ): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    await db.query(
      `UPDATE grievance_tickets
       SET status = 'RESOLVED',
           resolution_summary = $1,
           gro_assigned_user_id = $2,
           resolved_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = $3;`,
      [resolutionSummary, groUserId, ticketId]
    );
  }

  private static mapRow(r: any): GrievanceTicket {
    return {
      id: r.id,
      ticketNumber: r.ticket_number,
      participantId: Number(r.participant_id),
      category: r.category,
      subject: r.subject,
      description: r.description,
      status: r.status,
      priority: r.priority,
      groAssignedUserId: r.gro_assigned_user_id ? Number(r.gro_assigned_user_id) : null,
      resolutionSummary: r.resolution_summary,
      acknowledgmentDueAt: new Date(r.acknowledgment_due_at),
      resolutionDueAt: new Date(r.resolution_due_at),
      resolvedAt: r.resolved_at ? new Date(r.resolved_at) : null,
      createdAt: new Date(r.created_at),
    };
  }
}
