// =============================================================================
// Aadhaar Offline XML & Digilocker Adapter
// Strict Invariant: ZERO RAW AADHAAR NUMBERS STORED OR TRANSMITTED
// Compliance: Aadhaar Act 2016 Section 29, UIDAI Security Regulations,
//             and RBI KYC Directions 2025 §16 (Masked Aadhaar Only)
// =============================================================================

import crypto from 'crypto';
import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';

export interface AadhaarVerificationResult {
  aadhaarMasked: string; // Strictly formatted as "XXXX-XXXX-1234"
  xmlHashSha256: string; // SHA-256 of verified Digilocker XML
  uidaiRefToken: string; // Opaque verification reference token
  fullLegalName: string;
  dateOfBirth: string; // YYYY-MM-DD
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  status: 'SUCCESS' | 'INVALID_XML' | 'EXPIRED_OTP' | 'FAILED';
  verificationMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
}

export class AadhaarDigilockerAdapter {
  /**
   * Simulates Digilocker Offline XML verification with customer consent.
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
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Helper to ensure any accidental full string is converted to masked format
   */
  public static maskAadhaar(last4OrRaw: string): string {
    const digits = last4OrRaw.replace(/\D/g, '');
    const last4 = digits.slice(-4);
    return `XXXX-XXXX-${last4 || '1234'}`;
  }
}
