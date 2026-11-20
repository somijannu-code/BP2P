// =============================================================================
// Bankscart Sandbox Central KYC Registry (CKYCR) Provider Adapter
// Phase 18: Synthetic CKYC Search Simulation — Strictly ZERO Real CERSAI Lookups
// Compliance: CKYCR Data Minimization & RBI KYC Master Directions 2025 §55
// =============================================================================

import { SecurityCrypto } from '@/lib/security/crypto';
import {
  CKYCProvider,
  CKYCSearchRequest,
  CKYCProviderResult,
} from './types';

export class SandboxCKYCProvider implements CKYCProvider {
  public readonly providerName = 'SANDBOX_CERSAI_CKYCR_MOCK';

  /**
   * Executes simulated CKYC search using synthetic test data.
   */
  public async searchCKYC(req: CKYCSearchRequest): Promise<CKYCProviderResult> {
    const identifier = (req.identifier || '').trim().toUpperCase();
    const fullName = (req.fullName || '').trim();
    const timestamp = new Date().toISOString();

    // 1. Simulated Record Not Found: identifier contains '0000' or ends with 'NOTFOUND'
    if (identifier.includes('0000') || identifier.endsWith('NOTFOUND')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-CKYC-NOTFOUND-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. No CKYC record found for identifier.',
        timestamp,
        recordFound: false,
        rawResponse: { ckycStatus: 'NOT_FOUND', searchIdentifier: 'MASKED' },
      };
    }

    // 2. Simulated Provider Timeout/Error: identifier contains '9999'
    if (identifier.includes('9999')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-CKYC-TIMEOUT-${Date.now()}`,
        status: 'TIMEOUT',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Central KYC registry gateway timeout.',
        timestamp,
        recordFound: false,
        rawResponse: { simulatedCondition: 'GATEWAY_TIMEOUT' },
      };
    }

    // 3. Simulated Success Scenario: returns synthetic 14-digit CKYC record
    const syntheticCkycNumber = `90${Date.now().toString().slice(-12)}`;
    const maskedPan = identifier.length === 10 ? SecurityCrypto.maskPan(identifier) : 'ABCDE****F';

    return {
      providerName: this.providerName,
      providerReferenceId: `SIM-CKYC-SUCCESS-${Date.now()}`,
      status: 'SUCCESS',
      isSimulated: true,
      disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Synthetic Central KYC record returned.',
      timestamp,
      recordFound: true,
      ckycRecord: {
        ckycNumber: syntheticCkycNumber,
        fullName: fullName.toUpperCase() || 'SYNTHETIC PARTICIPANT',
        panMasked: maskedPan,
        dob: '1992-06-20',
        gender: 'MALE',
        addressLine: 'Flat 304, Green Meadows, S.V. Road',
        city: 'Mumbai',
        pincode: '400050',
        ovdType: 'AADHAAR_MASKED',
        kycDate: '2023-11-15',
        reportingEntity: 'State Bank of India',
      },
      rawResponse: {
        registrySource: 'CERSAI_SIMULATED',
        kinStatus: 'ACTIVE',
      },
    };
  }
}
