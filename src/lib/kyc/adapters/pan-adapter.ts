// =============================================================================
// PAN Verification Adapter (NSDL / Income Tax Department Interface)
// Enforces: Format validation, entity-type character check, Levenshtein fuzzy match,
//           and strict sandbox isolation.
// Compliance: RBI KYC Directions 2025 §15(a) & Mandatory PAN Verification
// =============================================================================

import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';

export interface PanVerificationResult {
  pan: string;
  panMasked: string;
  declaredName: string;
  registeredName: string;
  nameMatchScore: number; // 0 to 100
  entityType: 'INDIVIDUAL' | 'COMPANY' | 'FIRM' | 'HUF' | 'TRUST' | 'OTHER';
  status: 'SUCCESS' | 'INVALID_IDENTIFIER' | 'NAME_MISMATCH' | 'TIMEOUT' | 'PROVIDER_UNAVAILABLE';
  providerReference: string;
  verificationMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
  rawDetails?: Record<string, any>;
}

export class PanVerificationAdapter {
  private static readonly PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

  /**
   * Verifies a PAN coordinate against issuing authority database
   */
  public static async verifyPan(
    panRaw: string,
    declaredName: string
  ): Promise<PanVerificationResult> {
    const pan = panRaw.trim().toUpperCase();

    // 1. Format Validation Check
    if (!this.PAN_REGEX.test(pan)) {
      return {
        pan,
        panMasked: this.maskPan(pan),
        declaredName,
        registeredName: '',
        nameMatchScore: 0,
        entityType: 'INDIVIDUAL',
        status: 'INVALID_IDENTIFIER',
        providerReference: `SANDBOX-ERR-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    // 2. Decode Entity Type from 4th character
    const char4 = pan.charAt(3);
    let entityType: PanVerificationResult['entityType'] = 'INDIVIDUAL';
    switch (char4) {
      case 'P': entityType = 'INDIVIDUAL'; break;
      case 'C': entityType = 'COMPANY'; break;
      case 'F': entityType = 'FIRM'; break;
      case 'H': entityType = 'HUF'; break;
      case 'T': entityType = 'TRUST'; break;
      default: entityType = 'OTHER'; break;
    }

    // 3. Execution Gate: Ensure live calls fail-closed in sandbox
    const env = RegulatoryExecutionGate.getEnvironment();
    if (env === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('PAN_VERIFICATION');
      throw new Error("Live NSDL production endpoint not configured: BLOCKED -- LEGAL APPROVAL");
    }

    // 4. Sandbox Deterministic Simulation
    // If PAN ends with 'X' or '0', simulate error cases for thorough testing
    if (pan.endsWith('9999X')) {
      return {
        pan,
        panMasked: this.maskPan(pan),
        declaredName,
        registeredName: '',
        nameMatchScore: 0,
        entityType,
        status: 'PROVIDER_UNAVAILABLE',
        providerReference: `SANDBOX-TIMEOUT-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    // Normal simulated resolution: Normalize declared name as registered name
    const registeredName = declaredName.toUpperCase();
    const score = this.calculateLevenshteinSimilarity(declaredName.toUpperCase(), registeredName);

    const status = score >= 70 ? 'SUCCESS' : 'NAME_MISMATCH';

    return {
      pan,
      panMasked: this.maskPan(pan),
      declaredName,
      registeredName,
      nameMatchScore: score,
      entityType,
      status,
      providerReference: `NSDL-MOCK-${pan.substring(0, 5)}-${Date.now()}`,
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      rawDetails: {
        panStatus: 'EXISTING_AND_VALID',
        aadhaarSeedingStatus: 'SEEDED',
        category: entityType,
      },
    };
  }

  /**
   * Masks PAN according to tax privacy conventions: ABCDE1234F -> ABCDE****F
   */
  public static maskPan(pan: string): string {
    if (!pan || pan.length < 10) return 'XXXXX****X';
    return `${pan.substring(0, 5)}****${pan.substring(9)}`;
  }

  /**
   * Computes string similarity score between 0 and 100
   */
  public static calculateLevenshteinSimilarity(str1: string, str2: string): number {
    const s1 = str1.trim().toUpperCase();
    const s2 = str2.trim().toUpperCase();
    if (s1 === s2) return 100;
    if (s1.length === 0 || s2.length === 0) return 0;

    const matrix: number[][] = [];
    for (let i = 0; i <= s1.length; i++) matrix[i] = [i];
    for (let j = 0; j <= s2.length; j++) matrix[0][j] = j;

    for (let i = 1; i <= s1.length; i++) {
      for (let j = 1; j <= s2.length; j++) {
        const cost = s1[i - 1] === s2[j - 1] ? 0 : 1;
        matrix[i][j] = Math.min(
          matrix[i - 1][j] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j - 1] + cost
        );
      }
    }

    const distance = matrix[s1.length][s2.length];
    const maxLen = Math.max(s1.length, s2.length);
    const score = Math.round(((maxLen - distance) / maxLen) * 100);
    return Math.max(0, Math.min(100, score));
  }
}
