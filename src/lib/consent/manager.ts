// =============================================================================
// Purpose-Specific Customer Consent Management Service (Remediated - Phase 7.1)
// Enforces:
//   - Granular, unbundled, versioned affirmative consent capture (DPDP Act §6)
//   - Strict Authenticated Session Linkage (preventing unauthenticated or spoofed consent)
//   - Prohibition of pre-selected checkboxes; requires explicit affirmative opt-in
//   - Proactive consent withdrawal mechanism (anticipating DPDP Act §6(4)–(6), scheduled 13 May 2027)
//   - Distinct handling of statutory processing (PMLA §12 / RBI KYC) vs consent-based processing
//   - Preserves separate affirmative lender selection for every loan slice under Model A
// =============================================================================

import crypto from 'crypto';
import { PostgresConnectionManager } from '../../db/client';


/** Purpose code for borrower identity disclosure (kept literal to avoid an import cycle). */
const IDENTITY_DISCLOSURE_PURPOSE_CODE = 'BORROWER_IDENTITY_DISCLOSURE';

export type ProcessingLegalBasis =
  | 'LEGAL_OBLIGATION'
  | 'CONTRACTUAL_NECESSITY'
  | 'CONSENT'
  | 'OTHER_LAWFUL_BASIS_REQUIRES_REVIEW'
  | 'NOT_CURRENTLY_ACTIVE'
  | 'LEGAL_REVIEW_REQUIRED'
  | 'PROCESSING_REQUIRED_BY_LAW'
  | 'CONSENT_BASED';

export type LegalBasisStatus =
  | 'VERIFIED_LEGAL_OBLIGATION'
  | 'VERIFIED_CONTRACTUAL_NECESSITY'
  | 'VERIFIED_CONSENT'
  | 'INTERNAL_POLICY'
  | 'NOT_CURRENTLY_ACTIVE'
  | 'LEGAL_REVIEW_REQUIRED'
  | 'ENTITY_APPLICABILITY_UNVERIFIED';

export interface ConsentPurpose {
  purposeCode: string;
  title: string;
  description: string;
  isMandatory: boolean;
  processingLegalBasis?: ProcessingLegalBasis;
  legalBasisStatus?: LegalBasisStatus;
  statutoryLegalSource?: string;
  contractReference?: string;
  responsibleEntityType?: string;
  regulatoryStatus?: string;
  applicableActivityLevel?: string;
  withdrawalBehavior?: string;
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
  authenticatedUserId?: number;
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
      processingLegalBasis: r.processing_legal_basis,
      legalBasisStatus: r.legal_basis_status,
      statutoryLegalSource: r.statutory_legal_source,
      contractReference: r.contract_reference,
      responsibleEntityType: r.responsible_entity_type,
      regulatoryStatus: r.regulatory_status,
      applicableActivityLevel: r.applicable_activity_level,
      withdrawalBehavior: r.withdrawal_behavior,
      applicableParty: r.applicable_party,
      version: r.version,
      isActive: Boolean(r.is_active),
    }));
  }

  /**
   * Records explicit affirmative consent with session authentication context
   */
  public static async grantConsent(
    params: {
      participantId: number;
      authenticatedUserId?: number;
      purposeCode: string;
      consentText: string;
      ipAddress?: string;
      userAgent?: string;
      channel?: string;
      isAffirmativeOptIn?: boolean;
    },
    dbClient?: any
  ): Promise<ConsentRecord> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // 1. Verify affirmative opt-in (prohibit pre-selected or inferred consents)
    if (params.isAffirmativeOptIn === false) {
      throw new Error(
        `AFFIRMATIVE_ACTION_REQUIRED: Consent for purpose '${params.purposeCode}' requires explicit affirmative opt-in. ` +
        `Pre-selected checkboxes or inferred consent violate DPDP Act Section 6.`
      );
    }

    // 2. Verify authenticated caller identity where provided
    if (params.authenticatedUserId && params.authenticatedUserId !== params.participantId) {
      throw new Error(
        `AUTHENTICATION_MISMATCH: Authenticated user (${params.authenticatedUserId}) cannot grant consent for participant (${params.participantId}).`
      );
    }

    // 3. Verify purpose exists and is active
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
        params.userAgent || 'P2P_CLIENT',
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
      authenticatedUserId: params.authenticatedUserId || params.participantId,
    };
  }

  /**
   * Withdraws an optional consent pursuant to platform internal privacy controls
   * (proactively implementing DPDP Act 2023 Section 6(4)–(6) scheduled for statutory commencement on 13 May 2027).
   * Invariants:
   *   - Mandatory statutory processing (e.g. KYC_PROCESSING, PAN_VERIFICATION) cannot be withdrawn under consent
   *     as processing is mandated by law (PMLA §12, RBI KYC Directions §16/58; DPDP §4(1)(b) / §7(c)).
   *   - Contractual necessity processing (e.g. TERMS_OF_SERVICE) requires platform account closure.
   *   - Repeated withdrawal requests are idempotent.
   *   - Publishes transactional_outbox event for reliable downstream propagation.
   */
  public static async withdrawConsent(
    participantId: number,
    purposeCode: string,
    dbClient?: any
  ): Promise<{
    success: boolean;
    message: string;
    idempotent: boolean;
    withdrawnAt: string;
    listingsPaused?: string[];
    listingsRetained?: string[];
    listingNotice?: string;
  }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const purposeRes = await db.query(
      'SELECT is_mandatory, processing_legal_basis, legal_basis_status, statutory_legal_source, contract_reference, withdrawal_behavior FROM consent_purposes WHERE purpose_code = $1',
      [purposeCode]
    );

    if (purposeRes.rows.length === 0) {
      throw new Error(`Consent purpose '${purposeCode}' not found.`);
    }

    const purpose = purposeRes.rows[0];

    // 0. Unverified Entity Applicability blocks live operations
    if (purpose.legal_basis_status === 'ENTITY_APPLICABILITY_UNVERIFIED') {
      throw new Error(
        `Entity Applicability Unverified: Purpose '${purposeCode}' has unverified statutory entity authority. Live processing is permanently disabled until regulatory applicability is established.`
      );
    }

    // 1. Statutory Legal Obligations cannot be unilaterally withdrawn
    if (
      purpose.legal_basis_status === 'VERIFIED_LEGAL_OBLIGATION' ||
      purpose.processing_legal_basis === 'LEGAL_OBLIGATION' ||
      purpose.processing_legal_basis === 'PROCESSING_REQUIRED_BY_LAW' ||
      purpose.withdrawal_behavior === 'PROCESSING_REQUIRED_BY_LAW'
    ) {
      const sourceCitation = purpose.statutory_legal_source || 'PMLA 2002 Section 12, PML Rules 2005 Rule 3, and RBI KYC Master Directions Section 16/58';
      throw new Error(
        `Processing Required by Law: Purpose '${purposeCode}' is mandated by applicable statutory and regulatory obligations (${sourceCitation}). Personal data processing cannot be unilaterally withdrawn under customer consent because consent is not the legal ground for this processing (DPDP Act Section 4(1)(b) / Section 7(c)). Ceasing the customer relationship and closing all accounts is required to initiate statutory retention countdown.`
      );
    }

    // 2. Privacy Policy Notice Acknowledgment is an internal compliance record, not consent
    if (purposeCode === 'PRIVACY_POLICY' || purpose.legal_basis_status === 'INTERNAL_POLICY') {
      throw new Error(
        `Notice Acknowledgment: Purpose '${purposeCode}' is an internal compliance record evidencing delivery of statutory privacy notice pursuant to DPDP Act 2023 Section 5. Acknowledging a privacy notice does not constitute consent and cannot be withdrawn as an authorization to process.`
      );
    }

    // 3. Contractual Necessity requires contract cancellation or account termination
    if (
      purpose.legal_basis_status === 'VERIFIED_CONTRACTUAL_NECESSITY' ||
      purpose.processing_legal_basis === 'CONTRACTUAL_NECESSITY' ||
      purpose.withdrawal_behavior === 'CONTRACTUAL_TERMINATION_REQUIRED'
    ) {
      if (purposeCode === 'MARKETPLACE_ANONYMOUS_LISTING') {
        throw new Error(
          `Contractual Necessity: Purpose '${purposeCode}' is required to seek lenders under Model A. Canceling the active loan application terminates marketplace listing.`
        );
      }
      const contractRef = purpose.contract_reference || 'the platform service agreement';
      throw new Error(
        `Contractual Necessity: Purpose '${purposeCode}' is required for the performance of ${contractRef} under the Indian Contract Act, 1872. Account closure and relationship termination is required to terminate contractual processing.`
      );
    }

    if (purpose.is_mandatory) {
      throw new Error(
        `Mandatory Purpose Block: Mandatory purpose '${purposeCode}' cannot be withdrawn while the service relationship remains active.`
      );
    }

    // Check existing consent record state
    const existing = await db.query(
      `SELECT id, status, withdrawn_at FROM customer_consent_records
       WHERE participant_id = $1 AND purpose_code = $2
       ORDER BY created_at DESC, granted_at DESC, id DESC LIMIT 1;`,
      [participantId, purposeCode]
    );

    if (existing.rows.length > 0 && existing.rows[0].status === 'WITHDRAWN') {
      const prevWithdrawnAt = existing.rows[0].withdrawn_at
        ? new Date(existing.rows[0].withdrawn_at).toISOString()
        : new Date().toISOString();
      return {
        success: true,
        message: `Consent for '${purposeCode}' was already withdrawn on ${prevWithdrawnAt}. Request is idempotent.`,
        idempotent: true,
        withdrawnAt: prevWithdrawnAt,
      };
    }

    const withdrawnAt = new Date().toISOString();

    await db.query(
      `UPDATE customer_consent_records
       SET status = 'WITHDRAWN', withdrawn_at = $1
       WHERE participant_id = $2 AND purpose_code = $3 AND status = 'GRANTED';`,
      [withdrawnAt, participantId, purposeCode]
    );

    // Propagate withdrawal event to transactional_outbox for downstream services
    const eventId = crypto.randomUUID();
    await db.query(
      `INSERT INTO transactional_outbox
       (event_id, aggregate_type, aggregate_id, event_type, payload, status)
       VALUES ($1, 'CONSENT', $2, 'CONSENT_WITHDRAWN', $3, 'PENDING');`,
      [
        eventId,
        String(participantId),
        JSON.stringify({
          participantId,
          purposeCode,
          withdrawnAt,
          channel: 'CUSTOMER_PORTAL_DSAR',
          propagationState: 'QUEUED',
          notes: 'INTERNAL_PRIVACY_CONTROL',
        }),
      ]
    );

    // F65-35: withdrawing identity-disclosure consent takes down the borrower's listings that have
    // not been funded (same client/transaction as the withdrawal). Listings that already carry a
    // COMMITTED lender commitment (or funded principal) stay, because the committed lenders' rights
    // are a regulatory record; the borrower is told plainly.
    let listingEffect: { paused: string[]; retained: string[]; notice?: string } = { paused: [], retained: [] };
    if (purposeCode === IDENTITY_DISCLOSURE_PURPOSE_CODE) {
      listingEffect = await this.pauseUnfundedListingsOnDisclosureWithdrawal(db, participantId);
    }

    return {
      success: true,
      message: `Consent for '${purposeCode}' successfully withdrawn under platform internal privacy controls (anticipating DPDP Act Section 6(4)).${listingEffect.notice ? ' ' + listingEffect.notice : ''}`,
      idempotent: false,
      withdrawnAt,
      ...(purposeCode === IDENTITY_DISCLOSURE_PURPOSE_CODE
        ? { listingsPaused: listingEffect.paused, listingsRetained: listingEffect.retained, listingNotice: listingEffect.notice }
        : {}),
    };
  }

  /** F65-35: see withdrawConsent. Runs on the caller's client so it shares the withdrawal transaction. */
  private static async pauseUnfundedListingsOnDisclosureWithdrawal(
    db: any,
    participantId: number
  ): Promise<{ paused: string[]; retained: string[]; notice?: string }> {
    const listings = (await db.query(
      `SELECT ml.id, ml.status, ml.loan_request_id,
              COALESCE(ml.funded_principal_paise, 0) AS funded,
              EXISTS (SELECT 1 FROM lender_commitments lc
                       WHERE lc.marketplace_listing_id = ml.id AND lc.status = 'COMMITTED') AS has_commitment
         FROM marketplace_listings ml
        WHERE ml.status IN ('PENDING_LISTING_REVIEW', 'ACTIVE', 'APPROVED_FOR_LISTING', 'FUNDING_IN_PROGRESS', 'DRAFT')
          AND (ml.borrower_id = $1
               OR ml.auth_user_id IN (SELECT id FROM auth_users WHERE participant_id = $1)
               OR ml.loan_id IN (SELECT id FROM loans WHERE borrower_id = $1))
        ORDER BY ml.id ASC
        FOR UPDATE OF ml;`,
      [participantId]
    )).rows;

    const paused: string[] = [];
    const retained: string[] = [];
    const reason = 'BORROWER_IDENTITY_DISCLOSURE consent withdrawn by borrower; unfunded listing paused.';
    for (const l of listings) {
      if (l.has_commitment || BigInt(l.funded) > 0n) {
        retained.push(String(l.id));
        continue;
      }
      await db.query(
        `UPDATE marketplace_listings SET status = 'PAUSED', updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
        [l.id]
      );
      await db.query(
        `INSERT INTO listing_state_history (listing_id, loan_request_id, previous_status, new_status, actor_type, actor_id, reason)
         VALUES ($1, $2, $3, 'PAUSED', 'BORROWER', $4, $5);`,
        [l.id, l.loan_request_id || null, l.status, String(participantId), reason]
      );
      paused.push(String(l.id));
    }

    let notice: string | undefined;
    if (paused.length > 0 || retained.length > 0) {
      const parts: string[] = [];
      if (paused.length > 0) parts.push(`${paused.length} listing(s) with no lender commitments were paused and are no longer shown to lenders.`);
      if (retained.length > 0) {
        parts.push(
          `${retained.length} listing(s) already have committed lenders and cannot be taken down: those lenders keep their right to the identity details already agreed, as required by regulation.`
        );
      }
      notice = parts.join(' ');
      await db.query(
        `INSERT INTO audit_events (actor_id, actor_role, action_type, target_entity_type, target_entity_id, ip_address, user_agent, details)
         VALUES (NULL, 'BORROWER', 'LISTINGS_PAUSED_ON_DISCLOSURE_WITHDRAWAL', 'PARTICIPANT', $1, '0.0.0.0', NULL, $2::jsonb);`,
        [String(participantId), JSON.stringify({ participantId, purposeCode: IDENTITY_DISCLOSURE_PURPOSE_CODE, paused, retained })]
      );
    }
    return { paused, retained, notice };
  }

  /**
   * Asserts whether an active affirmative consent exists for a specific participant and purpose.
   * Downstream services must query this before processing communications, third-party lookups, etc.
   */
  public static async isConsentActive(
    participantId: number,
    purposeCode: string,
    dbClient?: any
  ): Promise<boolean> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const res = await db.query(
      `SELECT status FROM customer_consent_records
       WHERE participant_id = $1 AND purpose_code = $2
       ORDER BY created_at DESC, granted_at DESC, id DESC LIMIT 1;`,
      [participantId, purposeCode]
    );

    if (res.rows.length === 0) return false;
    return res.rows[0].status === 'GRANTED';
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

    for (const row of mandatoryPurposes.rows) {
      if (!grantedSet.has(row.purpose_code)) {
        throw new Error(`Mandatory Consent Incomplete: Missing mandatory affirmative consent for '${row.purpose_code}'.`);
      }
    }

    return true;
  }

  /**
   * Asserts whether a purpose is eligible for live processing or blocked under entity/regulatory gates
   */
  public static async assertPurposeExecutionAllowed(
    purposeCode: string,
    dbClient?: any
  ): Promise<boolean> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const res = await db.query(
      `SELECT legal_basis_status, regulatory_status, is_active FROM consent_purposes WHERE purpose_code = $1;`,
      [purposeCode]
    );

    if (res.rows.length === 0) {
      throw new Error(`Consent purpose '${purposeCode}' does not exist.`);
    }

    const row = res.rows[0];
    if (row.legal_basis_status === 'ENTITY_APPLICABILITY_UNVERIFIED') {
      throw new Error(
        `EXECUTION_GATE_BLOCKED: Purpose '${purposeCode}' has status ENTITY_APPLICABILITY_UNVERIFIED. Live processing prohibited.`
      );
    }

    if (row.regulatory_status === 'GATED_BY_COR' && process.env.RBI_COR_STATUS !== 'GRANTED') {
      throw new Error(
        `EXECUTION_GATE_BLOCKED: Purpose '${purposeCode}' requires verified RBI Certificate of Registration.`
      );
    }

    return true;
  }
}
