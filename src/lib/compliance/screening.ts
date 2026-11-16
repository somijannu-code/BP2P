// =============================================================================
// AML/CFT Screening & Customer Risk Classification Engine
// Implements: Sanctions screening (UNSC 1267/1988/1718 & MHA UAPA),
//             PEP evaluation, Customer Due Diligence (CDD), and Enhanced Due Diligence (EDD).
// Compliance: PMLA 2002, RBI KYC Directions 2025 §38, §41 & UAPA Section 51A
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { RegulatoryExecutionGate } from '../safety/regulatory-gate';

export interface SanctionsMatch {
  matchedName: string;
  listSource: 'UN_1267' | 'UN_1988' | 'UN_1718' | 'MHA_UAPA' | 'OFAC_SDN';
  designation: string;
  referenceNumber: string;
  confidenceScore: number; // 0 to 100
}

export interface ScreeningResult {
  screeningRequestId: string;
  participantId: number;
  screeningType: 'SANCTIONS' | 'PEP' | 'ADVERSE_MEDIA' | 'GLOBAL_WATCHLIST';
  matchStatus: 'NO_MATCH' | 'POTENTIAL_MATCH' | 'CONFIRMED_MATCH' | 'FALSE_POSITIVE';
  confidenceScore: number;
  matchedDetails: SanctionsMatch[];
  screeningMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
}

export interface RiskAssessmentInput {
  participantId: number;
  customerType: 'INDIVIDUAL_BORROWER' | 'INDIVIDUAL_LENDER' | 'BUSINESS_BORROWER';
  occupationType: string;
  annualIncomePaise: bigint;
  sourceOfFunds: string;
  isPoliticallyExposed: boolean;
  sanctionsMatchStatus: 'NO_MATCH' | 'POTENTIAL_MATCH' | 'CONFIRMED_MATCH' | 'FALSE_POSITIVE';
  isBeneficialOwnerUnresolved?: boolean;
}

export interface RiskAssessmentOutput {
  riskScore: number; // 0 to 100
  riskCategory: 'LOW' | 'MEDIUM' | 'HIGH';
  eddRequired: boolean;
  contributingFactors: string[];
  ruleVersion: string;
  assessedAt: string;
}

export class AmlComplianceEngine {
  public static readonly RULE_VERSION = 'v2025.1-PMLA-RBI';

  /**
   * Deterministic Sanctions & Watchlist Screening Simulator
   */
  public static async screenSanctions(
    participantId: number,
    fullName: string,
    dbClient?: any
  ): Promise<ScreeningResult> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const env = RegulatoryExecutionGate.getEnvironment();

    if (env === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('SANCTIONS_SCREENING');
      throw new Error("Live commercial sanctions API not configured: BLOCKED -- LEGAL APPROVAL");
    }

    const normalizedName = fullName.trim().toUpperCase();
    let matchStatus: ScreeningResult['matchStatus'] = 'NO_MATCH';
    let confidenceScore = 0;
    const matches: SanctionsMatch[] = [];

    // Deterministic simulation: Names containing designated test phrases simulate matches
    if (normalizedName.includes('SANCTION_TEST') || normalizedName.includes('TERROR_WATCH')) {
      matchStatus = 'CONFIRMED_MATCH';
      confidenceScore = 98;
      matches.push({
        matchedName: normalizedName,
        listSource: 'UN_1267',
        designation: 'Designated Terrorist Entity (Simulator Match)',
        referenceNumber: 'UNSC-SIM-1267-99',
        confidenceScore: 98,
      });
    } else if (normalizedName.includes('SUSPICIOUS_ALIAS') || normalizedName.includes('KHAN TEST')) {
      matchStatus = 'POTENTIAL_MATCH';
      confidenceScore = 65;
      matches.push({
        matchedName: 'KHAN, MOHAMMED (SIMULATED ENTRY)',
        listSource: 'MHA_UAPA',
        designation: 'Fourth Schedule UAPA Notification (Simulator Potential Match)',
        referenceNumber: 'MHA-UAPA-SIM-42',
        confidenceScore: 65,
      });
    }

    const res = await db.query(
      `INSERT INTO aml_screening_requests
       (participant_id, screening_type, provider_name, list_sources, screening_mode,
        match_status, match_confidence_score, matched_entity_details)
       VALUES ($1, 'SANCTIONS', 'SANDBOX_WATCHLIST_SIMULATOR', 'UN_1267,UN_1988,MHA_UAPA', 'SANDBOX', $2, $3, $4)
       RETURNING id, created_at;`,
      [participantId, matchStatus, confidenceScore, JSON.stringify(matches)]
    );

    // If a potential or confirmed match is detected, automatically log a compliance case
    if (matchStatus === 'POTENTIAL_MATCH' || matchStatus === 'CONFIRMED_MATCH') {
      await db.query(
        `INSERT INTO compliance_cases
         (participant_id, case_type, priority, status, maker_notes)
         VALUES ($1, 'SANCTIONS_POTENTIAL_MATCH', $2, 'OPEN', $3);`,
        [
          participantId,
          matchStatus === 'CONFIRMED_MATCH' ? 'CRITICAL' : 'HIGH',
          `Automated Watchlist match flagged with confidence ${confidenceScore}%. Review required under UAPA Section 51A.`,
        ]
      );
    }

    return {
      screeningRequestId: res.rows[0].id,
      participantId,
      screeningType: 'SANCTIONS',
      matchStatus,
      confidenceScore,
      matches,
      screeningMode: 'SANDBOX',
      timestamp: res.rows[0].created_at,
    } as any;
  }

  /**
   * Deterministic Politically Exposed Persons (PEP) Screening Simulator
   */
  public static async screenPep(
    participantId: number,
    fullName: string,
    isDeclaredPep: boolean,
    dbClient?: any
  ): Promise<ScreeningResult> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const normalizedName = fullName.trim().toUpperCase();

    let matchStatus: ScreeningResult['matchStatus'] = 'NO_MATCH';
    let confidenceScore = 0;
    const matches: SanctionsMatch[] = [];

    if (isDeclaredPep || normalizedName.includes('MINISTER') || normalizedName.includes('PEP_TEST')) {
      matchStatus = 'POTENTIAL_MATCH';
      confidenceScore = 85;
      matches.push({
        matchedName: normalizedName,
        listSource: 'OFAC_SDN',
        designation: 'Politically Exposed Person / Senior Government Official',
        referenceNumber: 'PEP-SIM-781',
        confidenceScore: 85,
      });

      // Under RBI KYC Directions §41: PEP is not an automatic rejection, but requires EDD & Senior Approval
      await db.query(
        `INSERT INTO compliance_cases
         (participant_id, case_type, priority, status, maker_notes)
         VALUES ($1, 'PEP_EVALUATION', 'HIGH', 'OPEN', $2);`,
        [
          participantId,
          `Customer flagged as Politically Exposed Person (PEP). Enhanced Due Diligence (EDD) and Senior Management review mandated under RBI KYC Directions §41.`,
        ]
      );
    }

    const res = await db.query(
      `INSERT INTO aml_screening_requests
       (participant_id, screening_type, provider_name, list_sources, screening_mode,
        match_status, match_confidence_score, matched_entity_details)
       VALUES ($1, 'PEP', 'SANDBOX_PEP_SIMULATOR', 'DOMESTIC_PEP,GLOBAL_PEP', 'SANDBOX', $2, $3, $4)
       RETURNING id, created_at;`,
      [participantId, matchStatus, confidenceScore, JSON.stringify(matches)]
    );

    return {
      screeningRequestId: res.rows[0].id,
      participantId,
      screeningType: 'PEP',
      matchStatus,
      confidenceScore,
      matches,
      screeningMode: 'SANDBOX',
      timestamp: res.rows[0].created_at,
    } as any;
  }

  /**
   * Transparent & Explainable Customer Risk Assessment Engine
   */
  public static assessCustomerRisk(input: RiskAssessmentInput): RiskAssessmentOutput {
    let score = 20; // Base low-risk score
    const factors: string[] = ['Baseline customer identity establishment'];

    // 1. Occupation & Nature of Business Risk
    const occ = input.occupationType.toUpperCase();
    if (['POLITICIAN', 'CASINO_GAMBLING', 'BULLION_DEALER', 'REAL_ESTATE_DEVELOPER'].some(h => occ.includes(h))) {
      score += 35;
      factors.push(`High-risk occupation sector: ${input.occupationType} (+35)`);
    } else if (['SELF_EMPLOYED', 'BUSINESS_OWNER'].some(m => occ.includes(m))) {
      score += 15;
      factors.push(`Moderate risk self-employed activity (+15)`);
    }

    // 2. PEP Status
    if (input.isPoliticallyExposed) {
      score += 30;
      factors.push('Declared or identified Politically Exposed Person (+30)');
    }

    // 3. Sanctions / Screening Status
    if (input.sanctionsMatchStatus === 'CONFIRMED_MATCH') {
      score += 50;
      factors.push('Confirmed watchlist / sanctions match (+50)');
    } else if (input.sanctionsMatchStatus === 'POTENTIAL_MATCH') {
      score += 25;
      factors.push('Unresolved potential sanctions match (+25)');
    }

    // 4. Beneficial Ownership Complexity
    if (input.isBeneficialOwnerUnresolved) {
      score += 20;
      factors.push('Unresolved complex beneficial ownership (+20)');
    }

    // Determine category
    let riskCategory: RiskAssessmentOutput['riskCategory'] = 'LOW';
    if (score >= 70) {
      riskCategory = 'HIGH';
    } else if (score >= 40) {
      riskCategory = 'MEDIUM';
    }

    const eddRequired = riskCategory === 'HIGH' || input.isPoliticallyExposed || input.sanctionsMatchStatus !== 'NO_MATCH';

    return {
      riskScore: Math.min(100, score),
      riskCategory,
      eddRequired,
      contributingFactors: factors,
      ruleVersion: this.RULE_VERSION,
      assessedAt: new Date().toISOString(),
    };
  }
}
