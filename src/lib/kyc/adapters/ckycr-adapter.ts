// =============================================================================
// Central KYC Registry (CKYCR) Search & Retrieval Adapter
// Emulates: CERSAI 14-digit CKYC search, record download, and OVD retrieval.
// Compliance: RBI KYC Directions 2025 §55 & Mandatory CKYCR Ingestion
// =============================================================================

import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';

export interface CkycRecord {
  ckycNumber: string; // 14-digit identifier
  fullName: string;
  panMasked: string;
  dob: string;
  gender: string;
  addressLine: string;
  city: string;
  pincode: string;
  ovdType: 'PASSPORT' | 'VOTER_ID' | 'DRIVING_LICENSE' | 'AADHAAR_MASKED';
  kycDate: string;
  reportingEntity: string;
}

export interface CkycSearchResult {
  status: 'FOUND' | 'NOT_FOUND' | 'PROVIDER_ERROR';
  ckycRecord?: CkycRecord;
  providerReference: string;
  verificationMode: 'SANDBOX' | 'PRODUCTION';
  timestamp: string;
}

export class CkycrAdapter {
  /**
   * Searches Central KYC Registry via PAN or Mobile Number
   */
  public static async searchCkyc(
    panMasked: string,
    fullName: string
  ): Promise<CkycSearchResult> {
    const env = RegulatoryExecutionGate.getEnvironment();
    if (env === 'production') {
      RegulatoryExecutionGate.assertOperationAllowed('CKYCR_ACCESS');
      throw new Error("Live CERSAI CKYCR production gateway not configured: BLOCKED -- LEGAL APPROVAL");
    }

    // Deterministic sandbox simulation:
    // If PAN ends with '9999X', simulate NOT_FOUND
    if (panMasked.includes('9999')) {
      return {
        status: 'NOT_FOUND',
        providerReference: `CERSAI-SEARCH-${Date.now()}`,
        verificationMode: 'SANDBOX',
        timestamp: new Date().toISOString(),
      };
    }

    // Normal simulated CKYC match
    const ckycNumber = `90${Date.now().toString().slice(-12)}`;
    return {
      status: 'FOUND',
      ckycRecord: {
        ckycNumber,
        fullName: fullName.toUpperCase(),
        panMasked,
        dob: '1990-05-15',
        gender: 'MALE',
        addressLine: 'Flat 402, Sunshine Heights, MG Road',
        city: 'Mumbai',
        pincode: '400001',
        ovdType: 'AADHAAR_MASKED',
        kycDate: '2023-08-20',
        reportingEntity: 'Sandbox reporting entity (simulated record)',
      },
      providerReference: `CERSAI-RESP-${Date.now()}`,
      verificationMode: 'SANDBOX',
      timestamp: new Date().toISOString(),
    };
  }
}
