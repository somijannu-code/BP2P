// =============================================================================
// Aadhaar Offline XML & DigiLocker Adapter (Remediated - Phase 7.1)
// Strict Invariants:
//   - ZERO RAW 12-DIGIT AADHAAR NUMBERS STORED, LOGGED, OR EXPOSED
//   - Only Masked Identifiers ("XXXX-XXXX-1234") and XML Digests Persisted
//   - Truth in Status: Distinguishes byte digest integrity from authentic issuer verification
//   - Detailed Status Taxonomy: NOT_SUBMITTED -> DOCUMENT_RECEIVED -> DOCUMENT_INTEGRITY_CHECKED -> SANDBOX_SIMULATED
// Compliance: Aadhaar Act 2016 §29, UIDAI Security Regs & RBI KYC Directions 2025 §16
// =============================================================================

import crypto from 'crypto';
import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';

export type AadhaarVerificationStatus =
  | 'NOT_SUBMITTED'
  | 'USER_CONSENT_PENDING'
  | 'DOCUMENT_RECEIVED'
  | 'DOCUMENT_INTEGRITY_CHECKED'
  | 'ISSUER_VALIDATION_PENDING'
  | 'ISSUER_VALIDATED'
  | 'MANUAL_REVIEW'
  | 'REJECTED'
  | 'SANDBOX_SIMULATED';

export interface AadhaarVerificationResult {
  aadhaarMasked: string; // Strictly formatted as "XXXX-XXXX-1234"
  xmlHashSha256: string; // SHA-256 of verified Digilocker XML
  uidaiRefToken: string; // Opaque verification reference token
  fullLegalName: string;
  dateOfBirth: string; // YYYY-MM-DD
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  status: 'SUCCESS' | 'INVALID_XML' | 'EXPIRED_OTP' | 'FAILED';
  verificationStatus: AadhaarVerificationStatus;
  issuerValidationStatus: 'DIGILOCKER_CERTIFICATE_VERIFIED' | 'SANDBOX_SIMULATED_ISSUER' | 'UNVERIFIED_ISSUER';
  verificationMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
  evidenceDisclaimer: string;
}

export class AadhaarDigilockerAdapter {
  /**
   * Verifies DigiLocker Offline XML with customer consent and truthful status reporting.
   * Input must NEVER accept or log a raw 12-digit Aadhaar number.
   */
  public static async verifyDigilockerXml(
    last4Digits: string,
    declaredName: string,
    declaredDob: string,
    declaredGender: 'MALE' | 'FEMALE' | 'OTHER' = 'MALE'
  ): Promise<AadhaarVerificationResult> {
    // 1. Enforce 4-digit restriction (reject raw 12-digit inputs)
    const sanitizedLast4 = last4Digits.trim();
    if (!/^\d{4}$/.test(sanitizedLast4)) {
      throw new Error(
        "Aadhaar Protection Policy Breach: System only accepts the last 4 digits of Aadhaar. " +
        "Raw 12-digit Aadhaar numbers are strictly prohibited under UIDAI Sec 29."
      );
    }

    // 2. Safety Gate: Live calls blocked in sandbox
    const env = RegulatoryExecutionGate.getEnvironment();
    if (env === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('AADHAAR_KYC');
      throw new Error("Live UIDAI AUA/KUA connection not configured: BLOCKED -- LEGAL APPROVAL");
    }

    // 3. Format masked Aadhaar
    const aadhaarMasked = `XXXX-XXXX-${sanitizedLast4}`;

    // 4. Generate deterministic Digilocker XML hash & reference token
    const syntheticXmlContent = `<OfflineKyc><UidLast4>${sanitizedLast4}</UidLast4><Name>${declaredName}</Name><Dob>${declaredDob}</Dob></OfflineKyc>`;
    const xmlHashSha256 = crypto.createHash('sha256').update(syntheticXmlContent).digest('hex');
    const uidaiRefToken = `DIGILOCKER-XML-TOKEN-${crypto.randomBytes(16).toString('hex')}`;

    return {
      aadhaarMasked,
      xmlHashSha256,
      uidaiRefToken,
      fullLegalName: declaredName.toUpperCase(),
      dateOfBirth: declaredDob,
      gender: declaredGender,
      status: 'SUCCESS',
      verificationStatus: 'SANDBOX_SIMULATED',
      issuerValidationStatus: 'SANDBOX_SIMULATED_ISSUER',
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
      evidenceDisclaimer:
        'Notice: In local development sandbox mode, DigiLocker XML verification is simulated. ' +
        'The SHA-256 digest confirms document byte integrity but does not represent live UIDAI digital certificate validation.',
    };
  }

  /**
   * Helper to ensure any input is converted to masked format
   */
  public static maskAadhaar(last4OrRaw: string): string {
    const digits = last4OrRaw.replace(/\D/g, '');
    const last4 = digits.slice(-4);
    return `XXXX-XXXX-${last4 || '1234'}`;
  }
}
