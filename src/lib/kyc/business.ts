// =============================================================================
// Business Customer KYC & Beneficial Ownership Engine (Remediated - Phase 7.1)
// Implements: Entity-Specific Statutory Thresholds under PMLA Rule 9(3)
//             and updated RBI KYC Master Directions 2025 Section 33.
// Entity Thresholds:
//   - Company (Pvt Ltd / Public Ltd): Controlling ownership interest > 10% (1000 bps)
//   - Partnership Firm & LLP: Ownership / entitlement to > 10% (1000 bps) of capital/profits
//   - Unincorporated Association / BOI: Entitlement to > 10% (1000 bps) of property/capital/profits
//   - Trust: Author, Trustee, Beneficiaries with >= 10% interest & persons with ultimate control
//   - Senior Managing Official (SMO) Fallback: When no natural person meets ownership test
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type ConstitutionType =
  | 'SOLE_PROPRIETORSHIP'
  | 'PARTNERSHIP_FIRM'
  | 'LLP'
  | 'PRIVATE_LIMITED'
  | 'PUBLIC_LIMITED'
  | 'UNINCORPORATED_ASSOCIATION'
  | 'TRUST_SOCIETY';

export interface BusinessEntity {
  id: number;
  borrowerParticipantId: number;
  legalBusinessName: string;
  tradeName?: string;
  constitutionType: ConstitutionType;
  cinOrLlpin?: string;
  gstin?: string;
  businessPanMasked: string;
  dateOfIncorporation: string;
  natureOfBusiness: string;
  isVerified: boolean;
}

export interface BeneficialOwner {
  id?: number;
  businessEntityId: number;
  fullLegalName: string;
  panMasked: string;
  aadhaarMasked: string;
  ownershipPercentageBps: number; // 1000 = 10.00%
  votingRightsPercentageBps: number;
  isControllingPerson: boolean;
  isSeniorManagingOfficialFallback?: boolean;
  isPep: boolean;
  kycVerificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
}

export interface BeneficialOwnershipEvaluation {
  isCompliant: boolean;
  constitutionType: ConstitutionType;
  statutoryThresholdBps: number;
  statutoryRuleCitation: string;
  totalOwnershipBps: number;
  beneficialOwnersCount: number;
  unverifiedCount: number;
  pepCount: number;
  smoFallbackApplied: boolean;
  hasUntraceableOwnershipChain: boolean;
  issues: string[];
}

export class BusinessKycService {
  /**
   * Helper returning statutory threshold in basis points for backwards compatibility
   */
  public static getStatutoryThresholdBps(constitution: ConstitutionType): number {
    return this.getStatutoryRule(constitution).thresholdBps;
  }

  /**
   * Entity-Specific Statutory Beneficial Ownership Thresholds & Legal Citations
   */
  public static getStatutoryRule(constitution: ConstitutionType): {
    thresholdBps: number;
    controllingTestDescription: string;
    citation: string;
  } {
    switch (constitution) {
      case 'PRIVATE_LIMITED':
      case 'PUBLIC_LIMITED':
        return {
          thresholdBps: 1000, // > 10.00%
          controllingTestDescription:
            'Natural persons exercising control through ownership of more than 10% of shares, capital or profits, or through voting rights or agreements.',
          citation: 'PML Rules 2005 Rule 9(3)(a) & RBI KYC Directions 2025 §33(a)',
        };
      case 'PARTNERSHIP_FIRM':
      case 'LLP':
        return {
          thresholdBps: 1000, // > 10.00%
          controllingTestDescription:
            'Natural persons having ownership of or entitlement to more than 10% of capital or profits of the partnership.',
          citation: 'PML Rules 2005 Rule 9(3)(b) & RBI KYC Directions 2025 §33(b)',
        };
      case 'UNINCORPORATED_ASSOCIATION':
        return {
          thresholdBps: 1000, // > 10.00%
          controllingTestDescription:
            'Natural persons having ownership of or entitlement to more than 10% of property or capital or profits of the association.',
          citation: 'PML Rules 2005 Rule 9(3)(c) & RBI KYC Directions 2025 §33(c)',
        };
      case 'TRUST_SOCIETY':
        return {
          thresholdBps: 1000, // >= 10.00%
          controllingTestDescription:
            'Identification of author of trust, trustee, beneficiaries with 10% or more interest, and any natural person exercising ultimate effective control.',
          citation: 'PML Rules 2005 Rule 9(3)(e) & RBI KYC Directions 2025 §33(e)',
        };
      case 'SOLE_PROPRIETORSHIP':
        return {
          thresholdBps: 10000, // 100.00%
          controllingTestDescription: 'Individual sole proprietor is 100% natural person owner.',
          citation: 'PML Rules 2005 Rule 9(3) & RBI KYC Directions 2025 §34',
        };
      default:
        return {
          thresholdBps: 1000,
          controllingTestDescription: 'Default statutory threshold 10% for juridical persons.',
          citation: 'PML Rules 2005 Rule 9(3)',
        };
    }
  }

  /**
   * Registers or updates a business entity
   */
  public static async registerBusinessEntity(
    params: {
      borrowerParticipantId: number;
      legalBusinessName: string;
      tradeName?: string;
      constitutionType: ConstitutionType;
      cinOrLlpin?: string;
      gstin?: string;
      businessPanMasked: string;
      dateOfIncorporation: string;
      natureOfBusiness: string;
    },
    dbClient?: any
  ): Promise<BusinessEntity> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const res = await db.query(
      `INSERT INTO business_entities
       (borrower_participant_id, legal_business_name, trade_name, constitution_type,
        cin_or_llpin, gstin, business_pan_masked, date_of_incorporation, nature_of_business)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *;`,
      [
        params.borrowerParticipantId,
        params.legalBusinessName,
        params.tradeName || null,
        params.constitutionType,
        params.cinOrLlpin || null,
        params.gstin || null,
        params.businessPanMasked,
        params.dateOfIncorporation,
        params.natureOfBusiness,
      ]
    );

    const row = res.rows[0];
    return {
      id: Number(row.id),
      borrowerParticipantId: Number(row.borrower_participant_id),
      legalBusinessName: row.legal_business_name,
      tradeName: row.trade_name,
      constitutionType: row.constitution_type,
      cinOrLlpin: row.cin_or_llpin,
      gstin: row.gstin,
      businessPanMasked: row.business_pan_masked,
      dateOfIncorporation: row.date_of_incorporation,
      natureOfBusiness: row.nature_of_business,
      isVerified: Boolean(row.is_verified),
    };
  }

  /**
   * Adds a beneficial owner to a registered business entity
   */
  public static async addBeneficialOwner(
    bo: BeneficialOwner,
    dbClient?: any
  ): Promise<BeneficialOwner> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    // Validate ownership bps
    if (bo.ownershipPercentageBps < 0 || bo.ownershipPercentageBps > 10000) {
      throw new Error(`Invalid ownership percentage: ${bo.ownershipPercentageBps} bps.`);
    }

    const res = await db.query(
      `INSERT INTO beneficial_owners
       (business_entity_id, full_legal_name, pan_masked, aadhaar_masked,
        ownership_percentage_bps, voting_rights_percentage_bps, is_controlling_person,
        is_pep, kyc_verification_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *;`,
      [
        bo.businessEntityId,
        bo.fullLegalName,
        bo.panMasked,
        bo.aadhaarMasked,
        bo.ownershipPercentageBps,
        bo.votingRightsPercentageBps,
        bo.isControllingPerson,
        bo.isPep,
        bo.kycVerificationStatus || 'PENDING',
      ]
    );

    const r = res.rows[0];
    return {
      id: Number(r.id),
      businessEntityId: Number(r.business_entity_id),
      fullLegalName: r.full_legal_name,
      panMasked: r.pan_masked,
      aadhaarMasked: r.aadhaar_masked,
      ownershipPercentageBps: Number(r.ownership_percentage_bps),
      votingRightsPercentageBps: Number(r.voting_rights_percentage_bps),
      isControllingPerson: Boolean(r.is_controlling_person),
      isSeniorManagingOfficialFallback: Boolean(bo.isSeniorManagingOfficialFallback),
      isPep: Boolean(r.is_pep),
      kycVerificationStatus: r.kyc_verification_status,
    };
  }

  /**
   * Evaluates beneficial ownership completeness and compliance prior to business loan approval
   */
  public static async evaluateBeneficialOwnershipCompleteness(
    businessEntityId: number,
    dbClient?: any,
    options?: { hasUntraceableOwnershipChain?: boolean }
  ): Promise<BeneficialOwnershipEvaluation> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const entityRes = await db.query(
      'SELECT constitution_type FROM business_entities WHERE id = $1',
      [businessEntityId]
    );

    if (entityRes.rows.length === 0) {
      throw new Error(`Business entity ${businessEntityId} not found.`);
    }

    const constitution = entityRes.rows[0].constitution_type as ConstitutionType;
    const rule = this.getStatutoryRule(constitution);

    const boRes = await db.query(
      'SELECT * FROM beneficial_owners WHERE business_entity_id = $1',
      [businessEntityId]
    );

    const issues: string[] = [];
    let totalBps = 0;
    let unverifiedCount = 0;
    let pepCount = 0;
    let smoFallbackCount = 0;

    for (const row of boRes.rows) {
      totalBps += Number(row.ownership_percentage_bps);
      if (row.kyc_verification_status !== 'VERIFIED') unverifiedCount++;
      if (row.is_pep) pepCount++;
      if (row.is_controlling_person && Number(row.ownership_percentage_bps) === 0) {
        smoFallbackCount++;
      }
    }

    // 1. Untraceable Ownership Check
    const untraceable = Boolean(options?.hasUntraceableOwnershipChain);
    if (untraceable) {
      issues.push(
        'UNRESOLVED_BENEFICIAL_OWNERSHIP: Complex multi-tiered holding structure contains untraceable natural persons. ' +
        'Automated clearance prohibited under RBI KYC Directions §33.'
      );
    }

    // 2. Minimum Natural Person Check
    if (boRes.rows.length === 0) {
      issues.push(
        `Mandatory Beneficial Ownership missing: At least one natural person controlling >= ${rule.thresholdBps / 100}% ` +
        `or Senior Managing Official (SMO) must be declared under ${rule.citation}.`
      );
    }

    // 3. Unverified KYC Check
    if (unverifiedCount > 0) {
      issues.push(`Unverified Beneficial Owners: ${unverifiedCount} beneficial owner(s) have pending KYC.`);
    }

    // 4. Arithmetic Invariant Check
    if (totalBps > 10000) {
      issues.push(`Ownership Arithmetic Invariant Breach: Total declared ownership (${totalBps / 100}%) exceeds 100%.`);
    }

    return {
      isCompliant: issues.length === 0,
      constitutionType: constitution,
      statutoryThresholdBps: rule.thresholdBps,
      statutoryRuleCitation: rule.citation,
      totalOwnershipBps: totalBps,
      beneficialOwnersCount: boRes.rows.length,
      unverifiedCount,
      pepCount,
      smoFallbackApplied: smoFallbackCount > 0,
      hasUntraceableOwnershipChain: untraceable,
      issues,
    };
  }
}
