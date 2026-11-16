// =============================================================================
// PAN Verification Adapter (NSDL / Protean / Income Tax Dept Interface) - Remediated Phase 7.1
// Distinguishes:
//   - Preliminary format validation & entity decoding (regex, 4th character)
//   - Explainable normalized fuzzy name matching (Levenshtein + Token Sort)
//   - Truthful verification state tracking: FORMAT_VALIDATED -> PROVIDER_CONFIRMED / SANDBOX_SIMULATED
// Compliance: Income Tax Act 1961 §139A & RBI KYC Master Directions 2025 §15(a)
// =============================================================================

import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';

export type PanLifecycleStatus =
  | 'FORMAT_VALIDATED'
  | 'ENTITY_TYPE_CHECKED'
  | 'NAME_MATCH_ESTIMATED'
  | 'PROVIDER_SUBMITTED'
  | 'PROVIDER_CONFIRMED'
  | 'PROVIDER_MISMATCH'
  | 'PROVIDER_UNAVAILABLE'
  | 'UNKNOWN'
  | 'MANUAL_REVIEW'
  | 'SANDBOX_SIMULATED';

export interface PanVerificationResult {
  pan: string;
  panMasked: string;
  declaredName: string;
  registeredName: string;
  normalizedDeclaredName: string;
  normalizedRegisteredName: string;
  nameMatchScore: number; // 0 to 100
  normalizationMethod: string;
  entityType: 'INDIVIDUAL' | 'COMPANY' | 'FIRM' | 'HUF' | 'TRUST' | 'OTHER';
  status: 'SUCCESS' | 'INVALID_IDENTIFIER' | 'NAME_MISMATCH' | 'TIMEOUT' | 'PROVIDER_UNAVAILABLE';
  lifecycleStatus: PanLifecycleStatus;
  providerReference: string;
  verificationMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
  disclaimer: string;
}

export class PanVerificationAdapter {
  private static readonly PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

  /**
   * Comprehensive Indian Name Normalizer (Removes honorifics, collapses spaces, token sorts)
   */
  public static normalizeIndianName(name: string): string {
    if (!name) return '';
    let n = name.toUpperCase().trim();

    // Remove common Indian honorifics and titles anywhere as prefix or word tokens
    n = n.replace(/\b(SHRI|SMT|KUMARI|MR|MRS|MS|DR|HONORABLE|PROF)\b\.?/gi, ' ');

    // Replace dots and punctuation with space
    n = n.replace(/[^A-Z\s]/g, ' ');

    // Collapse multiple spaces
    n = n.replace(/\s+/g, ' ').trim();

    // Sort name tokens to handle transposed name ordering (e.g. "Patel Priya" vs "Priya Patel")
    const tokens = n.split(' ').filter(Boolean).sort();
    return tokens.join(' ');
  }

  /**
   * Levenshtein Distance Calculator
   */
  public static levenshteinDistance(a: string, b: string): number {
    const matrix: number[][] = [];
    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }
    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }
    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1, // substitution
            matrix[i][j - 1] + 1,     // insertion
            matrix[i - 1][j] + 1      // deletion
          );
        }
      }
    }
    return matrix[b.length][a.length];
  }

  /**
   * Computes normalized similarity score (0 to 100)
   */
  public static calculateLevenshteinSimilarity(str1: string, str2: string): number {
    const norm1 = this.normalizeIndianName(str1);
    const norm2 = this.normalizeIndianName(str2);

    if (norm1 === norm2) return 100;
    const maxLen = Math.max(norm1.length, norm2.length);
    if (maxLen === 0) return 100;

    const distance = this.levenshteinDistance(norm1, norm2);
    const score = Math.round((1 - distance / maxLen) * 100);
    return Math.max(0, Math.min(100, score));
  }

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
        normalizedDeclaredName: this.normalizeIndianName(declaredName),
        normalizedRegisteredName: '',
        nameMatchScore: 0,
        normalizationMethod: 'TOKEN_SORT_LEVENSHTEIN',
        entityType: 'INDIVIDUAL',
        status: 'INVALID_IDENTIFIER',
        lifecycleStatus: 'UNKNOWN',
        providerReference: `SANDBOX-ERR-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
        disclaimer: 'PAN rejected at preliminary format regex validation.',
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
    // If PAN ends with '9999X', simulate timeout/error for resilience tests
    if (pan.endsWith('9999X')) {
      return {
        pan,
        panMasked: this.maskPan(pan),
        declaredName,
        registeredName: '',
        normalizedDeclaredName: this.normalizeIndianName(declaredName),
        normalizedRegisteredName: '',
        nameMatchScore: 0,
        normalizationMethod: 'TOKEN_SORT_LEVENSHTEIN',
        entityType,
        status: 'PROVIDER_UNAVAILABLE',
        lifecycleStatus: 'PROVIDER_UNAVAILABLE',
        providerReference: `SANDBOX-TIMEOUT-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
        disclaimer: 'Simulated NSDL API timeout.',
      };
    }

    // Simulated registered name
    const registeredName = declaredName.toUpperCase();
    const normalizedDeclared = this.normalizeIndianName(declaredName);
    const normalizedRegistered = this.normalizeIndianName(registeredName);
    const score = this.calculateLevenshteinSimilarity(declaredName, registeredName);

    const isMatch = score >= 70;
    const status = isMatch ? 'SUCCESS' : 'NAME_MISMATCH';
    const lifecycleStatus: PanLifecycleStatus = isMatch ? 'SANDBOX_SIMULATED' : 'PROVIDER_MISMATCH';

    return {
      pan,
      panMasked: this.maskPan(pan),
      declaredName,
      registeredName,
      normalizedDeclaredName: normalizedDeclared,
      normalizedRegisteredName: normalizedRegistered,
      nameMatchScore: score,
      normalizationMethod: 'TOKEN_SORT_LEVENSHTEIN',
      entityType,
      status,
      lifecycleStatus,
      providerReference: `SANDBOX-NSDL-REF-${Date.now()}`,
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      disclaimer:
        'Notice: This result is simulated in local sandbox mode. ' +
        'Format and entity checks passed; official verification requires authorized Protean/NSDL API credentials.',
    };
  }

  /**
   * Masks a PAN string to "ABCDE****F"
   */
  public static maskPan(pan: string): string {
    const clean = pan.trim().toUpperCase();
    if (clean.length !== 10) return clean;
    return `${clean.slice(0, 5)}****${clean.slice(9)}`;
  }
}
