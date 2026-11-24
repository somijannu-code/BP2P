// =============================================================================
// KYC & Verification Provider Classification & Audit Registry
// Phase 24.1: Truthful Classification of Simulated vs. Production Verification
//
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23(1): Mandatory Participant Due Diligence
//       Paragraph 4(11): Customer Due Diligence (KYC Direction 2016)
//       Paragraph 26: CA Net-Worth Certification Verification (ICAI UDIN)
//       Paragraph 47: Information Technology Governance & Security Controls
//   - Prevention of Money Laundering Act (PMLA), 2002: Section 12 (CDD Maintenance)
//   - Income Tax Act, 1961: Section 139A (PAN Verification)
//
// Invariants:
//   - Every verification mechanism must be truthfully classified into:
//       1. SIMULATED_IMPLEMENTATION: Algorithmic sandbox implementation mimicking live behavior
//       2. REAL_INTEGRATION: Production connection to certified external authority
//       3. MOCK_RESPONSE: Static mock response generator
//       4. TEST_FIXTURE: Deterministic dataset for integration test assertions
//       5. UNAVAILABLE_PROVIDER: Missing integration failing closed
//   - Under zero circumstances may SIMULATED, MOCK, or TEST_FIXTURE providers execute
//     or authorize live regulated lending in production mode.
// =============================================================================

import { isProduction } from '../../../config/environment';
import { RegulatoryExecutionGate } from '../../safety/regulatory-gate';

export type ProviderClassification =
  | 'SIMULATED_IMPLEMENTATION'
  | 'REAL_INTEGRATION'
  | 'MOCK_RESPONSE'
  | 'TEST_FIXTURE'
  | 'UNAVAILABLE_PROVIDER';

export interface ProviderAuditRecord {
  providerId: string;
  serviceName: string;
  classification: ProviderClassification;
  isProductionAuthorized: boolean;
  activeProviderClass: string;
  governingStatute: string;
  sandboxBehaviorSummary: string;
  productionPrerequisites: string[];
}

export class KycProviderAuditRegistry {
  private static readonly PROVIDER_REGISTRY: ProviderAuditRecord[] = [
    {
      providerId: 'PAN_VERIFICATION',
      serviceName: 'PAN Identity Coordinate Verification',
      classification: 'SIMULATED_IMPLEMENTATION',
      isProductionAuthorized: false,
      activeProviderClass: 'SandboxPANProvider',
      governingStatute: 'Income Tax Act 1961 §139A & RBI NBFC-P2P Directions 2025 Para 4(11)',
      sandboxBehaviorSummary:
        'Validates PAN checksum format and deterministic blind index. Returns synthetic name match and verified status in sandbox without external API calls.',
      productionPrerequisites: [
        'Contract with licensed NSDL / Protean eGov / UTIITSL verification API provider',
        'Production API credentials and mutual TLS client certificates installed in secure vault',
        'Signed Data Processing Agreement (DPA) under DPDP Act 2023',
        'Regulatory Execution Gate live PAN verification permission unlocked',
      ],
    },
    {
      providerId: 'BANK_ACCOUNT_PENNY_DROP',
      serviceName: 'Bank Account Ownership Penny-Drop Verification',
      classification: 'SIMULATED_IMPLEMENTATION',
      isProductionAuthorized: false,
      activeProviderClass: 'SandboxBankVerificationProvider',
      governingStatute: 'RBI NBFC-P2P Directions 2025 Para 19 (Dual Escrow Servicing Norms)',
      sandboxBehaviorSummary:
        'Simulates ₹1.00 IMPS/NEFT penny-drop credit, returns synthetic UTR and name match score without initiating real financial ledger or banking transactions.',
      productionPrerequisites: [
        'Commercial agreement with NPCI/IMPS-integrated partner bank or payment gateway',
        'Production Escrow Bank API credentials with automated bank statement reconciliation',
        'Signed Trustee Escrow Agreement complying with Paragraph 19 directions',
        'Dual-escrow account operationalization with scheduled settlement windows',
      ],
    },
    {
      providerId: 'CKYC_REGISTRY',
      serviceName: 'Central KYC Registry (CKYCR) Search & Download',
      classification: 'SIMULATED_IMPLEMENTATION',
      isProductionAuthorized: false,
      activeProviderClass: 'SandboxCKYCProvider',
      governingStatute: 'Prevention of Money Laundering (Maintenance of Records) Rules §9 & RBI KYC Direction 2016',
      sandboxBehaviorSummary:
        'Simulates 14-digit CKYC search and retrieval of synthetic OVD (Passport/Voter/DL) records without connecting to CERSAI SFTP or API gateway.',
      productionPrerequisites: [
        'Formal CERSAI registration as a regulated reporting entity (RE)',
        'CERSAI public key infrastructure (PKI) digital signature certificates',
        'Dedicated secure SFTP / REST API tunnel to CERSAI production servers',
        'Regulatory Execution Gate live CKYCR access unlocked',
      ],
    },
    {
      providerId: 'DOCUMENT_DIGITAL_VAULT',
      serviceName: 'Document Authenticity & Cryptographic Storage',
      classification: 'TEST_FIXTURE',
      isProductionAuthorized: false,
      activeProviderClass: 'SandboxDocumentProvider',
      governingStatute: 'Information Technology Act 2000 §65B & RBI KYC Master Direction 2016',
      sandboxBehaviorSummary:
        'Computes SHA-256 cryptographic digests on synthetic test files and stores metadata in sandbox schema without connecting to DigiLocker or third-party OCR engines.',
      productionPrerequisites: [
        'DigiLocker direct NAD/UIDAI authorized requester integration',
        'FIPS 140-2 Level 3 Hardware Security Module (HSM) or AWS KMS envelope encryption for document storage',
        'Certified automated OCR and facial liveliness verification service',
      ],
    },
    {
      providerId: 'CA_NET_WORTH_CERTIFICATION',
      serviceName: 'Practicing Chartered Accountant Net-Worth Verification',
      classification: 'TEST_FIXTURE',
      isProductionAuthorized: false,
      activeProviderClass: 'CaCertificationService (Sandbox Fixture / Dual Maker-Checker)',
      governingStatute: 'RBI NBFC-P2P Directions 2025 Paragraph 26 (Aggregate Limits Across P2P Platforms)',
      sandboxBehaviorSummary:
        'Enforces platform Maker-Checker approval and statutory threshold checks (₹50,00,000 net worth for exposure > ₹10,00,000) with synthetic ICAI UDIN fixtures.',
      productionPrerequisites: [
        'ICAI UDIN live API verification integration for authenticating chartered accountant credentials',
        'Independent empanelled CA verification audit workflow with non-repudiation logging',
        'Strict dual-control Maker-Checker segregation with distinct user identity checks',
      ],
    },
  ];

  /**
   * Returns complete provider audit inventory.
   */
  public static getAllProviderAudits(): ProviderAuditRecord[] {
    return [...this.PROVIDER_REGISTRY];
  }

  /**
   * Returns audit details for a specific provider.
   */
  public static getProviderAudit(providerId: string): ProviderAuditRecord | undefined {
    return this.PROVIDER_REGISTRY.find((p) => p.providerId === providerId);
  }

  /**
   * Asserts that no simulated, mock, or test fixture providers are permitted to execute in production mode.
   * Throws immediately with a regulatory breach exception if called in production environment.
   */
  public static assertNoSimulatedProvidersInProduction(providerId?: string): void {
    const isProd = isProduction() || RegulatoryExecutionGate.getEnvironment() === 'production';
    if (!isProd) {
      return; // Permitted in sandbox
    }

    if (providerId) {
      const provider = this.getProviderAudit(providerId);
      if (!provider || !provider.isProductionAuthorized) {
        throw new Error(
          `[REGULATORY_GATE_BREACH] Provider '${providerId}' is classified as '${provider?.classification || 'UNAVAILABLE_PROVIDER'}' and is strictly forbidden from executing in live production mode.`
        );
      }
    } else {
      const unauthorized = this.PROVIDER_REGISTRY.filter((p) => !p.isProductionAuthorized);
      if (unauthorized.length > 0) {
        throw new Error(
          `[REGULATORY_GATE_BREACH] ${unauthorized.length} KYC/verification providers are in simulation/test fixture status and cannot be activated for live production operations.`
        );
      }
    }
  }
}
