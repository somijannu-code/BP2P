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
import { findSanctionsMatches, unreadableName } from './un-sanctions-refresh';
import { RegulatoryExecutionGate } from '../safety/regulatory-gate';

/** SHA-256 of an empty file: a source stamped with it was never loaded. */
export const EMPTY_LIST_CHECKSUM = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export type ScreeningSourceCode =
  | 'UNSC_OTHER' // other UN Security Council regimes in the consolidated list (Phase 72)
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
  /** The customer's name is this entry's name spelled another way. */
  spelledDifferently?: boolean;
  /** The entry's other name that matched. */
  matchedAs?: string;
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
   * Queries authoritative aml_screening_sources table and enforces fail-closed behavior.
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

    // 1. Fail-Safe Invariant: Explicit query failure cannot produce a CLEAR result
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

    // 2. Fail-Safe Invariant: Explicit stale source simulation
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

    // 3. Database-Level Source Freshness & Availability Check
    try {
      const sourceRows = await db.query(
        `SELECT source_code, refresh_status, last_refreshed_at, sha256_checksum,
                EXISTS (SELECT 1 FROM aml_sanctions_entries e WHERE e.source_code = aml_screening_sources.source_code) AS has_entries
         FROM aml_screening_sources
         WHERE source_code IN ('UNSC_1267', 'UNSC_1988', 'UNSC_1718', 'MHA_UAPA');`
      );

      const foundCodes = new Set(sourceRows.rows.map((r: any) => r.source_code));
      for (const required of sources) {
        if (!foundCodes.has(required)) {
          return {
            screeningRequestId: `REQ-UNAVAIL-${Date.now()}`,
            participantId,
            screeningType: 'SANCTIONS',
            matchStatus: 'POTENTIAL_MATCH',
            outcomeStatus: 'SOURCE_UNAVAILABLE',
            confidenceScore: 0,
            matchedDetails: [],
            sourcesQueried: sources,
            isSourceStale: true,
            screeningMode: 'SANDBOX',
            timestamp: new Date().toISOString(),
            disclaimer: `FAIL-SAFE TRIGGERED: Mandatory sanctions source '${required}' is missing from database register.`,
          };
        }
      }

      const nowTime = Date.now();
      for (const r of sourceRows.rows) {
        if (r.refresh_status === 'STALE') {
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
            disclaimer: `FAIL-SAFE TRIGGERED: Sanctions source '${r.source_code}' status is STALE. Clearance prohibited.`,
          };
        }
        if (r.refresh_status === 'REFRESH_FAILED') {
          return {
            screeningRequestId: `REQ-FAILED-${Date.now()}`,
            participantId,
            screeningType: 'SANCTIONS',
            matchStatus: 'POTENTIAL_MATCH',
            outcomeStatus: 'SOURCE_UNAVAILABLE',
            confidenceScore: 0,
            matchedDetails: [],
            sourcesQueried: sources,
            isSourceStale: true,
            screeningMode: 'SANDBOX',
            timestamp: new Date().toISOString(),
            disclaimer: `FAIL-SAFE TRIGGERED: Sanctions source '${r.source_code}' is in REFRESH_FAILED state.`,
          };
        }

        const ageMs = nowTime - new Date(r.last_refreshed_at).getTime();
        if (ageMs > 24 * 60 * 60 * 1000) {
          return {
            screeningRequestId: `REQ-AGE-STALE-${Date.now()}`,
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
            disclaimer: `FAIL-SAFE TRIGGERED: Source '${r.source_code}' last refreshed ${Math.round(ageMs / 3600000)}h ago (> 24h).`,
          };
        }

        // Phase 93: a list that was never loaded, or has no entries, finds nobody. That is not a clear result.
        if (!r.has_entries || String(r.sha256_checksum).trim() === EMPTY_LIST_CHECKSUM) {
          return {
            screeningRequestId: `REQ-EMPTY-${Date.now()}`,
            participantId,
            screeningType: 'SANCTIONS',
            matchStatus: 'POTENTIAL_MATCH',
            outcomeStatus: 'SOURCE_UNAVAILABLE',
            confidenceScore: 0,
            matchedDetails: [],
            sourcesQueried: sources,
            isSourceStale: true,
            screeningMode: 'SANDBOX',
            timestamp: new Date().toISOString(),
            disclaimer: `FAIL-SAFE TRIGGERED: Sanctions source '${r.source_code}' has no entries loaded. Clearance prohibited.`,
          };
        }
      }
    } catch (err: any) {
      return {
        screeningRequestId: `REQ-ERR-${Date.now()}`,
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
        disclaimer: `FAIL-SAFE TRIGGERED: Database query error during source check: ${err.message}`,
      };
    }

    const normalizedName = fullName.trim().toUpperCase();
    let matchStatus: ScreeningResult['matchStatus'] = 'NO_MATCH';
    let outcomeStatus: ScreeningOutcomeStatus = 'CLEAR';
    let confidenceScore = 0;
    const matches: SanctionsMatch[] = [];

    // Deterministic simulation
    if (normalizedName.includes('SANCTION_TEST') || normalizedName.includes('TERROR_WATCH') || normalizedName === 'DAWOOD IBRAHIM') {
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
    } else if (
      normalizedName.includes('SUSPICIOUS_ALIAS') ||
      normalizedName.includes('KHAN TEST') ||
      normalizedName.includes('DAWOOD') ||
      normalizedName.includes('KASKAR')
    ) {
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

    // Phase 97: a name that can't be compared in full is not a clear result. A person has to look.
    if (matchStatus === 'NO_MATCH' && unreadableName(fullName)) {
      matchStatus = 'POTENTIAL_MATCH';
      outcomeStatus = 'REVIEW_REQUIRED';
    }

    // Phase 72: also check the loaded UN Security Council list (names and aliases, word order
    // ignored). A hit is a POTENTIAL_MATCH for human review, never an automatic rejection.
    // A database error here fails closed: the screening cannot be treated as clear.
    try {
      const listHits = await findSanctionsMatches(fullName, db);
      for (const h of listHits) {
        matches.push({
          matchedName: h.primary_name,
          listSource: h.source_code as ScreeningSourceCode,
          designation: `${h.source_code === 'MHA_UAPA' ? 'Home Ministry list under the UAPA' : 'UN Security Council list'}${h.list_type ? ` (${h.list_type})` : ''}`,
          referenceNumber: h.reference_number,
          confidenceScore: h.spelling ? 70 : 85,
          ...(h.spelling ? { spelledDifferently: true } : {}),
          ...(h.matched_as ? { matchedAs: h.matched_as } : {}),
        });
      }
      if (listHits.length && (matchStatus === 'NO_MATCH' || outcomeStatus === 'REVIEW_REQUIRED')) {
        matchStatus = 'POTENTIAL_MATCH';
        outcomeStatus = 'POTENTIAL_MATCH';
        confidenceScore = Math.max(...matches.map((m) => m.confidenceScore));
      }
    } catch {
      return {
        screeningRequestId: `REQ-ERR-${Date.now()}`,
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
        disclaimer: 'FAIL-SAFE TRIGGERED: The sanctions list could not be searched. Clearance prohibited.',
      };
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
      disclaimer: 'Sandbox simulated watchlist screening against UNSC and MHA UAPA Schedule IV registries. (NOT_LIVE_TESTED with external network in sandbox mode).',
    };
  }

  /**
   * Refreshes an official watchlist source with checksum integrity verification
   */
  public static async refreshSource(params: {
    sourceCode: ScreeningSourceCode;
    rawContent: string;
    versionTag: string;
    dbClient?: any;
  }): Promise<{
    success: boolean;
    isContentChanged: boolean;
    checksum: string;
    status: 'ACTIVE' | 'STALE' | 'REFRESH_FAILED';
    message: string;
  }> {
    const db = params.dbClient || (await PostgresConnectionManager.getClient());
    const cryptoMod = await import('crypto');

    // 1. Check for empty response
    if (!params.rawContent || params.rawContent.trim() === '') {
      await db.query(
        `UPDATE aml_screening_sources
         SET refresh_status = 'REFRESH_FAILED'
         WHERE source_code = $1;`,
        [params.sourceCode]
      );
      return {
        success: false,
        isContentChanged: false,
        checksum: '',
        status: 'REFRESH_FAILED',
        message: 'Source returned empty or whitespace-only response body.',
      };
    }

    // 2. Check for malformed response
    if (params.rawContent.startsWith('MALFORMED_DATA') || params.rawContent.includes('<corrupt>')) {
      await db.query(
        `UPDATE aml_screening_sources
         SET refresh_status = 'REFRESH_FAILED'
         WHERE source_code = $1;`,
        [params.sourceCode]
      );
      return {
        success: false,
        isContentChanged: false,
        checksum: '',
        status: 'REFRESH_FAILED',
        message: 'Source returned malformed or unparseable data structure.',
      };
    }

    // 3. Compute checksum and compare
    const newChecksum = cryptoMod.createHash('sha256').update(params.rawContent).digest('hex');

    const existingRes = await db.query(
      `SELECT sha256_checksum FROM aml_screening_sources WHERE source_code = $1;`,
      [params.sourceCode]
    );

    const oldChecksum = existingRes.rows[0]?.sha256_checksum;
    const isContentChanged = oldChecksum !== newChecksum;

    await db.query(
      `UPDATE aml_screening_sources
       SET last_refreshed_at = CURRENT_TIMESTAMP,
           refresh_status = 'ACTIVE',
           sha256_checksum = $1,
           version_tag = $2
       WHERE source_code = $3;`,
      [newChecksum, params.versionTag, params.sourceCode]
    );

    return {
      success: true,
      isContentChanged,
      checksum: newChecksum,
      status: 'ACTIVE',
      message: isContentChanged
        ? `Source '${params.sourceCode}' successfully updated with new content checksum: ${newChecksum.slice(0, 16)}...`
        : `Source '${params.sourceCode}' content unchanged; refresh timestamp updated.`,
    };
  }

  /**
   * Explicitly marks a source as STALE for testing or governance triggers
   */
  public static async markSourceStale(sourceCode: ScreeningSourceCode, dbClient?: any): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    await db.query(
      `UPDATE aml_screening_sources SET refresh_status = 'STALE' WHERE source_code = $1;`,
      [sourceCode]
    );
  }

  /**
   * Explicitly marks a source as REFRESH_FAILED for testing or incident response
   */
  public static async markSourceFailed(sourceCode: ScreeningSourceCode, dbClient?: any): Promise<void> {
    const db = dbClient || (await PostgresConnectionManager.getClient());
    await db.query(
      `UPDATE aml_screening_sources SET refresh_status = 'REFRESH_FAILED' WHERE source_code = $1;`,
      [sourceCode]
    );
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
      factors.push('Occupation outside the higher-risk sectors (+5)');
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
