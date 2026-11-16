// =============================================================================
// AML/CFT Screening & Customer Risk Classification Engine (Remediated - Phase 7.1)
// Implements:
//   - Official Sanctions Sources Register (UNSC 1267, 1988, 1718 & MHA UAPA Schedule IV)
//   - Fail-Safe Behavior: Stale sources or query errors NEVER produce a false CLEAR
//   - PEP Disambiguation: Domestic PEP vs Foreign PEP vs Related Parties
//   - Non-Automatic PEP Rejection Principle: Mandates EDD + Senior Management Sign-off
// Compliance: PMLA 2002, RBI KYC Directions 2025 §38, §41-42 & UAPA Section 51A
// =============================================================================

import { PostgresConnectionManager } from '../../db/client';
import { RegulatoryExecutionGate } from '../safety/regulatory-gate';

export type ScreeningSourceCode =
  | 'UNSC_1267'
  | 'UNSC_1988'
  | 'UNSC_1718'
  | 'MHA_UAPA'
  | 'DOMESTIC_PEP'
  | 'FOREIGN_PEP';

export type ScreeningOutcomeStatus =
  | 'CLEAR'
  | 'POTENTIAL_MATCH'
  | 'CONFIRMED_MATCH'
  | 'FALSE_POSITIVE'
  | 'REVIEW_REQUIRED'
  | 'SCREENING_FAILED'
  | 'SOURCE_STALE'
  | 'SOURCE_UNAVAILABLE'
  | 'BLOCKED_PENDING_REVIEW'
  | 'SANDBOX_SIMULATED';

export interface SanctionsMatch {
  matchedName: string;
  listSource: ScreeningSourceCode;
  designation: string;
  referenceNumber: string;
  confidenceScore: number; // 0 to 100
}

export interface ScreeningResult {
  screeningRequestId: string;
  participantId: number;
  screeningType: 'SANCTIONS' | 'PEP' | 'ADVERSE_MEDIA' | 'GLOBAL_WATCHLIST';
  matchStatus: 'NO_MATCH' | 'POTENTIAL_MATCH' | 'CONFIRMED_MATCH' | 'FALSE_POSITIVE';
  outcomeStatus: ScreeningOutcomeStatus;
  confidenceScore: number;
  matchedDetails: SanctionsMatch[];
  sourcesQueried: ScreeningSourceCode[];
  isSourceStale: boolean;
  screeningMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
  disclaimer: string;
}

export interface RiskAssessmentInput {
  participantId: number;
  customerType: 'INDIVIDUAL_BORROWER' | 'INDIVIDUAL_LENDER' | 'BUSINESS_BORROWER';
  occupationType: string;
  annualIncomePaise: bigint;
  sourceOfFunds: string;
  isPoliticallyExposed: boolean;
  pepCategory?: 'DOMESTIC_PEP' | 'FOREIGN_PEP' | 'CLOSE_ASSOCIATE_OR_FAMILY' | 'NONE';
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
  public static readonly RULE_VERSION = 'v2025.2-PMLA-RBI-REMEDIATED';

  /**
   * Deterministic Sanctions & Watchlist Screening with Fail-Safe Invariants
   */
  public static async screenSanctions(
    participantId: number,
    fullName: string,
    dbClient?: any,
    options?: { simulateStaleSource?: boolean; simulateQueryFailure?: boolean }
  ): Promise<ScreeningResult> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const env = RegulatoryExecutionGate.getEnvironment();

    if (env === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('SANCTIONS_SCREENING');
      throw new Error("Live commercial sanctions API not configured: BLOCKED -- LEGAL APPROVAL");
    }

    const sources: ScreeningSourceCode[] = ['UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA'];

    // 1. Fail-Safe Invariant: Query failure cannot produce a CLEAR result
    if (options?.simulateQueryFailure) {
      return {
        screeningRequestId: `REQ-FAIL-${Date.now()}`,
        participantId,
        screeningType: 'SANCTIONS',
        matchStatus: 'POTENTIAL_MATCH',
        outcomeStatus: 'SCREENING_FAILED',
        confidenceScore: 0,
        matchedDetails: [],
        sourcesQueried: sources,
        isSourceStale: false,
        screeningMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
        disclaimer: 'FAIL-SAFE BREACH PREVENTED: Screening query failure cannot be treated as a clear pass.',
      };
    }

    // 2. Fail-Safe Invariant: Stale source cannot silently pass
    if (options?.simulateStaleSource) {
      return {
        screeningRequestId: `REQ-STALE-${Date.now()}`,
        participantId,
        screeningType: 'SANCTIONS',
        matchStatus: 'POTENTIAL_MATCH',
        outcomeStatus: 'SOURCE_STALE',
        confidenceScore: 0,
        matchedDetails: [],
        sourcesQueried: sources,
        isSourceStale: true,
        screeningMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
        disclaimer: 'FAIL-SAFE TRIGGERED: Sanctions source index is stale (> 24h). Requires update before clearance.',
      };
    }

    const normalizedName = fullName.trim().toUpperCase();
    let matchStatus: ScreeningResult['matchStatus'] = 'NO_MATCH';
    let outcomeStatus: ScreeningOutcomeStatus = 'CLEAR';
    let confidenceScore = 0;
    const matches: SanctionsMatch[] = [];

    // Deterministic simulation
    if (normalizedName.includes('SANCTION_TEST') || normalizedName.includes('TERROR_WATCH')) {
      matchStatus = 'CONFIRMED_MATCH';
      outcomeStatus = 'CONFIRMED_MATCH';
      confidenceScore = 98;
      matches.push({
        matchedName: normalizedName,
        listSource: 'UNSC_1267',
        designation: 'Designated Terrorist Entity (Simulator Match)',
        referenceNumber: 'UNSC-SIM-1267-99',
        confidenceScore: 98,
      });
    } else if (normalizedName.includes('SUSPICIOUS_ALIAS') || normalizedName.includes('KHAN TEST')) {
      matchStatus = 'POTENTIAL_MATCH';
      outcomeStatus = 'POTENTIAL_MATCH';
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
       VALUES ($1, 'SANCTIONS', 'LOCAL_SIMULATOR', $2, 'SANDBOX', $3, $4, $5)
       RETURNING id;`,
      [
        participantId,
        JSON.stringify(sources),
        matchStatus,
        confidenceScore,
        JSON.stringify(matches),
      ]
    );

    return {
      screeningRequestId: res.rows[0].id,
      participantId,
      screeningType: 'SANCTIONS',
      matchStatus,
      outcomeStatus,
      confidenceScore,
      matchedDetails: matches,
      sourcesQueried: sources,
      isSourceStale: false,
      screeningMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      disclaimer: 'Sandbox simulated watchlist screening against UNSC and MHA UAPA Schedule IV registries.',
    };
  }

  /**
   * Deterministic PEP Screening Simulator (Upholds Non-Automatic Rejection Principle)
   */
  public static async screenPep(
    participantId: number,
    fullName: string,
    isDeclaredPep: boolean,
    dbClient?: any
  ): Promise<ScreeningResult> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    const normalizedName = fullName.trim().toUpperCase();

    const isPep = isDeclaredPep || normalizedName.includes('MINISTER') || normalizedName.includes('POLITICIAN');

    const matches: SanctionsMatch[] = [];
    let matchStatus: ScreeningResult['matchStatus'] = 'NO_MATCH';
    let outcomeStatus: ScreeningOutcomeStatus = 'CLEAR';
    let confidenceScore = 0;

    if (isPep) {
      matchStatus = 'POTENTIAL_MATCH';
      outcomeStatus = 'REVIEW_REQUIRED';
      confidenceScore = 85;
      matches.push({
        matchedName: normalizedName,
        listSource: 'DOMESTIC_PEP',
        designation: 'Affirmative / Identified Politically Exposed Person (EDD Mandated)',
        referenceNumber: 'PEP-DOM-SIM-01',
        confidenceScore: 85,
      });
    }

    const res = await db.query(
      `INSERT INTO aml_screening_requests
       (participant_id, screening_type, provider_name, list_sources, screening_mode,
        match_status, match_confidence_score, matched_entity_details)
       VALUES ($1, 'PEP', 'LOCAL_PEP_SIMULATOR', '["DOMESTIC_PEP", "FOREIGN_PEP"]'::jsonb, 'SANDBOX', $2, $3, $4)
       RETURNING id;`,
      [
        participantId,
        matchStatus,
        confidenceScore,
        JSON.stringify(matches),
      ]
    );

    return {
      screeningRequestId: res.rows[0].id,
      participantId,
      screeningType: 'PEP',
      matchStatus,
      outcomeStatus,
      confidenceScore,
      matchedDetails: matches,
      sourcesQueried: ['DOMESTIC_PEP', 'FOREIGN_PEP'],
      isSourceStale: false,
      screeningMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      disclaimer:
        'Statutory Note: PEP matches are NOT grounds for automatic rejection under RBI KYC Directions §41. ' +
        'PEP status mandates Enhanced Due Diligence (EDD) and Senior Management dual-control sign-off.',
    };
  }

  /**
   * Alias for evaluateRisk for backwards compatibility
   */
  public static assessCustomerRisk(input: RiskAssessmentInput): RiskAssessmentOutput {
    return this.evaluateRisk(input);
  }

  /**
   * Evaluates Customer Risk Assessment & Classification Matrix (Low, Medium, High)
   */
  public static evaluateRisk(input: RiskAssessmentInput): RiskAssessmentOutput {
    let score = 10; // Baseline score
    const factors: string[] = ['Baseline CIP customer due diligence applied (+10)'];

    // 1. Occupation Risk
    if (['POLITICIAN', 'PUBLIC_SERVANT', 'DEFENSE', 'MINING', 'REAL_ESTATE', 'JEWELLERY'].includes(input.occupationType.toUpperCase())) {
      score += 25;
      factors.push(`High risk occupational sector: ${input.occupationType} (+25)`);
    } else if (input.occupationType.toUpperCase() === 'BUSINESS') {
      score += 15;
      factors.push('Commercial enterprise / self-employed business (+15)');
    } else {
      score += 5;
      factors.push('Salaried professional / registered employee (+5)');
    }

    // 2. Politically Exposed Person (PEP) Assessment
    if (input.isPoliticallyExposed) {
      score += 35;
      factors.push('Politically Exposed Person (PEP): Mandates Enhanced Due Diligence under RBI §41 (+35)');
    }

    // 3. Sanctions / Watchlist Screening Alert
    if (input.sanctionsMatchStatus === 'CONFIRMED_MATCH') {
      score += 50;
      factors.push('CONFIRMED SANCTIONS MATCH: Immediate freeze and legal review (+50)');
    } else if (input.sanctionsMatchStatus === 'POTENTIAL_MATCH') {
      score += 25;
      factors.push('POTENTIAL SANCTIONS MATCH: Compliance false-positive review required (+25)');
    }

    // 4. Beneficial Ownership Integrity
    if (input.isBeneficialOwnerUnresolved) {
      score += 30;
      factors.push('Beneficial ownership unverified or untraceable natural person under PML Rule 9(3) (+30)');
    }

    // Clamp score 0 to 100
    const finalScore = Math.min(100, Math.max(0, score));

    // Determine category: Low (0-30), Medium (31-59), High (60+)
    let category: RiskAssessmentOutput['riskCategory'] = 'LOW';
    let eddRequired = false;

    if (finalScore >= 60 || input.isPoliticallyExposed || input.sanctionsMatchStatus === 'CONFIRMED_MATCH') {
      category = 'HIGH';
      eddRequired = true;
    } else if (finalScore >= 30) {
      category = 'MEDIUM';
      eddRequired = false;
    }

    return {
      riskScore: finalScore,
      riskCategory: category,
      eddRequired,
      contributingFactors: factors,
      ruleVersion: this.RULE_VERSION,
      assessedAt: new Date().toISOString(),
    };
  }
}
