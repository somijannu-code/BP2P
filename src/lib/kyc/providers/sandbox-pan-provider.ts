// =============================================================================
// Bankscart Sandbox PAN Verification Provider Adapter
// Phase 18: Synthetic Sandbox Simulation — Strictly ZERO Real Provider Calls
// Compliance: Zero Plaintext PAN Logging & Income Tax Act §139A Format Validation
// =============================================================================

import { SecurityCrypto } from '@/lib/security/crypto';
import { PanVerificationAdapter } from '../adapters/pan-adapter';
import {
  PANVerificationProvider,
  PANVerificationRequest,
  PANProviderResult,
} from './types';

export class SandboxPANProvider implements PANVerificationProvider {
  public readonly providerName = 'SANDBOX_PROTEAN_NSDL_MOCK';

  private static readonly PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

  /**
   * Executes simulated PAN verification using synthetic test data.
   * Under no circumstances are live API calls dispatched to Protean or NSDL.
   */
  public async verifyPAN(req: PANVerificationRequest): Promise<PANProviderResult> {
    const rawPan = (req.pan || '').trim().toUpperCase();
    const declaredName = (req.declaredName || '').trim();

    // 1. Format validation (Indian PAN pattern)
    if (!SandboxPANProvider.PAN_REGEX.test(rawPan)) {
      const masked = rawPan.length === 10 ? SecurityCrypto.maskPan(rawPan) : 'INVALID_FORMAT';
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-PAN-ERR-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Invalid PAN syntax.',
        timestamp: new Date().toISOString(),
        panMasked: masked,
        declaredName,
        registeredName: '',
        nameMatchScore: 0,
        entityType: 'INDIVIDUAL',
        rawResponse: { errorCode: 'INVALID_PAN_FORMAT' },
      };
    }

    const panMasked = SecurityCrypto.maskPan(rawPan);

    // 2. Decode entity type from 4th character
    const char4 = rawPan.charAt(3);
    let entityType: PANProviderResult['entityType'] = 'INDIVIDUAL';
    switch (char4) {
      case 'P': entityType = 'INDIVIDUAL'; break;
      case 'C': entityType = 'COMPANY'; break;
      case 'F': entityType = 'FIRM'; break;
      case 'H': entityType = 'HUF'; break;
      case 'T': entityType = 'TRUST'; break;
      default: entityType = 'OTHER'; break;
    }

    const timestamp = new Date().toISOString();

    // 3. Deterministic Synthetic Failure Scenarios
    // Ends with 9999X -> Simulated Provider Timeout
    if (rawPan.endsWith('9999X')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-PAN-TIMEOUT-${Date.now()}`,
        status: 'TIMEOUT',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Simulated issuing database timeout.',
        timestamp,
        panMasked,
        declaredName,
        registeredName: '',
        nameMatchScore: 0,
        entityType,
        rawResponse: { simulatedCondition: 'TIMEOUT_AFTER_30000MS' },
      };
    }

    // Ends with 8888M -> Simulated Manual Review Required
    if (rawPan.endsWith('8888M')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-PAN-REVIEW-${Date.now()}`,
        status: 'MANUAL_REVIEW',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Ambiguous identity match flagged for manual review.',
        timestamp,
        panMasked,
        declaredName,
        registeredName: declaredName.toUpperCase() + ' (AMBIGUOUS)',
        nameMatchScore: 65,
        entityType,
        rawResponse: { simulatedCondition: 'AMBIGUOUS_NAME_FLAGGED' },
      };
    }

    // Ends with 7777F -> Simulated Not Found / Inactive PAN
    if (rawPan.endsWith('7777F')) {
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-PAN-NOTFOUND-${Date.now()}`,
        status: 'FAILED',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. PAN record not found in issuing registry.',
        timestamp,
        panMasked,
        declaredName,
        registeredName: '',
        nameMatchScore: 0,
        entityType,
        rawResponse: { simulatedCondition: 'RECORD_NOT_FOUND' },
      };
    }

    // 4. Name Matching Simulation
    // If declared name contains "MISMATCH", trigger simulated mismatch
    if (declaredName.toUpperCase().includes('MISMATCH')) {
      const syntheticRegistered = 'DIFFERENT PERSON NAME';
      const score = PanVerificationAdapter.calculateLevenshteinSimilarity(declaredName, syntheticRegistered);
      return {
        providerName: this.providerName,
        providerReferenceId: `SIM-PAN-MISMATCH-${Date.now()}`,
        status: 'MISMATCH',
        isSimulated: true,
        disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Name match score below statutory threshold.',
        timestamp,
        panMasked,
        declaredName,
        registeredName: syntheticRegistered,
        nameMatchScore: score,
        entityType,
        rawResponse: { nameMatchScore: score, thresholdRequired: 70 },
      };
    }

    // Standard Success Scenario
    const registeredName = declaredName.toUpperCase();
    const score = PanVerificationAdapter.calculateLevenshteinSimilarity(declaredName, registeredName);

    return {
      providerName: this.providerName,
      providerReferenceId: `SIM-PAN-SUCCESS-${Date.now()}`,
      status: 'SUCCESS',
      isSimulated: true,
      disclaimer: 'SIMULATED — NOT A REAL VERIFICATION. Synthetic sandbox match generated successfully.',
      timestamp,
      panMasked,
      declaredName,
      registeredName,
      nameMatchScore: score,
      entityType,
      rawResponse: {
        panStatus: 'OPERATIONAL',
        aadhaarSeedingStatus: 'LINKED',
        issuanceDate: '2018-04-12',
      },
    };
  }

  public async getStatus(providerRefId: string): Promise<PANProviderResult> {
    return {
      providerName: this.providerName,
      providerReferenceId: providerRefId,
      status: 'SUCCESS',
      isSimulated: true,
      disclaimer: 'SIMULATED — NOT A REAL VERIFICATION.',
      timestamp: new Date().toISOString(),
      panMasked: 'ABCDE****F',
      declaredName: 'SYNTHETIC USER',
      registeredName: 'SYNTHETIC USER',
      nameMatchScore: 100,
      entityType: 'INDIVIDUAL',
    };
  }
}
