// =============================================================================
// Business Customer KYC & Beneficial Ownership Engine
// Implements: Beneficial owner identification thresholds under PMLA Rule 9(3)
//             (2023 Amendment: 10% for Companies, 10% for Partnerships/LLPs, 10% for Trusts)
// Compliance: Prevention of Money-laundering (Maintenance of Records) Rules, 2005
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';

export type ConstitutionType =
  | 'SOLE_PROPRIETORSHIP'
  | 'PARTNERSHIP_FIRM'
  | 'LLP'
  | 'PRIVATE_LIMITED'
  | 'PUBLIC_LIMITED'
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
  isPep: boolean;
  kycVerificationStatus: 'PENDING' | 'VERIFIED' | 'REJECTED';
}

export class BusinessKycService {
  /**
   * Statutory Beneficial Ownership Thresholds under PMLA Rule 9(3) (amended 2023)
   */
  public static getStatutoryThresholdBps(constitution: ConstitutionType): number {
    switch (constitution) {
      case 'PRIVATE_LIMITED':
      case 'PUBLIC_LIMITED':
        return 1000; // 10.00% ownership or control
      case 'PARTNERSHIP_FIRM':
      case 'LLP':
        return 1000; // 10.00% of capital or profits
      case 'TRUST_SOCIETY':
        return 1000; // 10.00% interest in trust
      case 'SOLE_PROPRIETORSHIP':
        return 10000; // 100.00% single owner
      default:
        return 1000;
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
      isPep: Boolean(r.is_pep),
      kycVerificationStatus: r.kyc_verification_status,
    };
  }

  /**
   * Evaluates beneficial ownership completeness and compliance prior to business loan approval
   */
  public static async evaluateBeneficialOwnershipCompleteness(
    businessEntityId: number,
    dbClient?: any
  ): Promise<{
    isCompliant: boolean;
    totalOwnershipBps: number;
    beneficialOwnersCount: number;
    unverifiedCount: number;
    pepCount: number;
    issues: string[];
  }> {
    const db = dbClient || (await PostgresConnectionManager.getClient());

    const entityRes = await db.query(
      'SELECT constitution_type FROM business_entities WHERE id = $1',
      [businessEntityId]
    );

    if (entityRes.rows.length === 0) {
      throw new Error(`Business entity ${businessEntityId} not found.`);
    }

    const constitution = entityRes.rows[0].constitution_type as ConstitutionType;
    const thresholdBps = this.getStatutoryThresholdBps(constitution);

    const boRes = await db.query(
      'SELECT * FROM beneficial_owners WHERE business_entity_id = $1',
      [businessEntityId]
    );

    const issues: string[] = [];
    let totalBps = 0;
    let unverifiedCount = 0;
    let pepCount = 0;

    for (const row of boRes.rows) {
      totalBps += Number(row.ownership_percentage_bps);
      if (row.kyc_verification_status !== 'VERIFIED') unverifiedCount++;
      if (row.is_pep) pepCount++;
    }

    if (boRes.rows.length === 0) {
      issues.push(`Mandatory Beneficial Ownership missing: At least one natural person controlling >= ${thresholdBps / 100}% must be declared under PMLA Rule 9(3).`);
    }

    if (unverifiedCount > 0) {
      issues.push(`Unverified Beneficial Owners: ${unverifiedCount} beneficial owner(s) have pending KYC.`);
    }

    if (totalBps > 10000) {
      issues.push(`Ownership Arithmetic Invariant Breach: Total declared ownership (${totalBps / 100}%) exceeds 100%.`);
    }

    return {
      isCompliant: issues.length === 0,
      totalOwnershipBps: totalBps,
      beneficialOwnersCount: boRes.rows.length,
      unverifiedCount,
      pepCount,
      issues,
    };
  }
}
