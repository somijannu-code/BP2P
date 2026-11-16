// =============================================================================
// Purpose-Specific Customer Consent Management Service
// Enforces: Granular, unbundled, versioned, affirmative consent capture.
// Compliance: Digital Personal Data Protection Act, 2023 §6 & RBI Model A Invariants
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../../db/client';

export interface ConsentPurpose {
  purposeCode: string;
  title: string;
  description: string;
  isMandatory: boolean;
  applicableParty: 'BORROWER' | 'LENDER' | 'ALL';
  version: string;
  isActive: boolean;
}

export interface ConsentRecord {
  id: string;
  participantId: number;
  purposeCode: string;
  consentVersion: string;
  consentTextSha256: string;
  status: 'GRANTED' | 'WITHDRAWN' | 'EXPIRED';
  grantedAt: Date;
  withdrawnAt?: Date;
  ipAddress?: string;
  userAgent?: string;
  channel: string;
}

export class ConsentManagementService {
  /**
   * Retrieves all active consent purposes applicable to the specified participant type
   */
  public static async getApplicablePurposes(
    party: 'BORROWER' | 'LENDER',
    dbClient?: any
  ): Promise<ConsentPurpose[]> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const res = await db.query(
      `SELECT * FROM consent_purposes
       WHERE is_active = TRUE AND (applicable_party = $1 OR applicable_party = 'ALL')
       ORDER BY is_mandatory DESC, purpose_code ASC;`,
      [party]
    );

    return res.rows.map((r: any) => ({
      purposeCode: r.purpose_code,
      title: r.title,
      description: r.description,
      isMandatory: Boolean(r.is_mandatory),
      applicableParty: r.applicable_party,
      version: r.version,
      isActive: Boolean(r.is_active),
    }));
  }

  /**
   * Records explicit affirmative consent for a purpose
   */
  public static async grantConsent(
    params: {
      participantId: number;
      purposeCode: string;
      consentText: string;
      ipAddress?: string;
      userAgent?: string;
      channel?: string;
    },
    dbClient?: any
  ): Promise<ConsentRecord> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // Verify purpose exists and is active
    const purposeRes = await db.query(
      'SELECT version FROM consent_purposes WHERE purpose_code = $1 AND is_active = TRUE',
      [params.purposeCode]
    );

    if (purposeRes.rows.length === 0) {
      throw new Error(`Invalid or inactive consent purpose code: '${params.purposeCode}'.`);
    }

    const version = purposeRes.rows[0].version;
    const sha256 = crypto.createHash('sha256').update(params.consentText).digest('hex');

    const res = await db.query(
      `INSERT INTO customer_consent_records
       (participant_id, purpose_code, consent_version, consent_text_sha256,
        status, ip_address, user_agent, channel)
       VALUES ($1, $2, $3, $4, 'GRANTED', $5, $6, COALESCE($7, 'WEB_PORTAL'))
       RETURNING *;`,
      [
        params.participantId,
        params.purposeCode,
        version,
        sha256,
        params.ipAddress || '127.0.0.1',
        params.userAgent || 'Mozilla/5.0 (Testbed Client)',
        params.channel || 'WEB_PORTAL',
      ]
    );

    const r = res.rows[0];
    return {
      id: r.id,
      participantId: Number(r.participant_id),
      purposeCode: r.purpose_code,
      consentVersion: r.consent_version,
      consentTextSha256: r.consent_text_sha256,
      status: r.status,
      grantedAt: new Date(r.granted_at),
      ipAddress: r.ip_address,
      userAgent: r.user_agent,
      channel: r.channel,
    };
  }

  /**
   * Withdraws an optional consent (e.g. MARKETING_OPT_IN).
   * Mandatory regulatory consents (e.g. KYC_PROCESSING) cannot be unilaterally withdrawn during active relationship.
   */
  public static async withdrawConsent(
    participantId: number,
    purposeCode: string,
    dbClient?: any
  ): Promise<{ success: boolean; message: string }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const purposeRes = await db.query(
      'SELECT is_mandatory FROM consent_purposes WHERE purpose_code = $1',
      [purposeCode]
    );

    if (purposeRes.rows.length === 0) {
      throw new Error(`Consent purpose '${purposeCode}' not found.`);
    }

    if (purposeRes.rows[0].is_mandatory) {
      throw new Error(
        `Statutory Retention Block: Mandatory consent '${purposeCode}' cannot be withdrawn ` +
        `while a loan, application, or servicing account remains active. Ceasing the service relationship is required.`
      );
    }

    await db.query(
      `UPDATE customer_consent_records
       SET status = 'WITHDRAWN', withdrawn_at = CURRENT_TIMESTAMP
       WHERE participant_id = $1 AND purpose_code = $2 AND status = 'GRANTED';`,
      [participantId, purposeCode]
    );

    return {
      success: true,
      message: `Consent for '${purposeCode}' successfully withdrawn.`,
    };
  }

  /**
   * Validates that all mandatory consents have been affirmatively granted
   */
  public static async assertMandatoryConsentsPresent(
    participantId: number,
    party: 'BORROWER' | 'LENDER',
    dbClient?: any
  ): Promise<boolean> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const mandatoryPurposes = await db.query(
      `SELECT purpose_code FROM consent_purposes
       WHERE is_mandatory = TRUE AND (applicable_party = $1 OR applicable_party = 'ALL');`,
      [party]
    );

    const grantedConsents = await db.query(
      `SELECT DISTINCT purpose_code FROM customer_consent_records
       WHERE participant_id = $1 AND status = 'GRANTED';`,
      [participantId]
    );

    const grantedSet = new Set(grantedConsents.rows.map((r: any) => r.purpose_code));
    const missing: string[] = [];

    for (const row of mandatoryPurposes.rows) {
      if (!grantedSet.has(row.purpose_code)) {
        missing.push(row.purpose_code);
      }
    }

    if (missing.length > 0) {
      throw new Error(
        `Mandatory Consent Incomplete: Missing affirmative consent for [${missing.join(', ')}]. ` +
        `Customer onboarding cannot proceed under DPDP Act 2023.`
      );
    }

    return true;
  }
}
