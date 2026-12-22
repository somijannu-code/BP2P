import crypto from 'crypto';

// =============================================================================
// Repayment Schedule Management, Loan Servicing & Delinquency Domain Types
// Phase 26.1: Model A Manual Marketplace & Explicit Individual Servicing
//
// Regulatory Baseline & Governance Classification:
//   - Statutory Obligations (RBI Master Direction – NBFC-P2P Directions, 2025):
//       Paragraph 23(5): Assistance in disbursement and repayments
//       Paragraph 23(6): Loan recovery services without platform guarantee
//       Paragraph 24(1): ₹50,00,000 Lender Aggregate Exposure Cap
//       Paragraph 24(2): ₹10,00,000 Borrower Aggregate Exposure Cap
//       Paragraph 24(3): ₹50,000 Single Lender-to-Borrower Exposure Cap
//       Paragraph 29:    36 Months Maximum Loan Tenure Cap (enforced by DB check constraint)
//       Paragraphs 45–50: Fair Practices Code (FPC) compliance
//       Paragraph 46:    Recovery conduct & prohibition of harassment, threats, or odd-hour outreach
//
//   - Board-Approved Policies (Provisional in Sandbox pending formal Board adoption):
//       Paragraph 32(1): Participant Eligibility Policy
//       Paragraph 32(2): Pricing Policy
//       Paragraph 32(3): Matching and Mapping Policy (Operationalized via Model A architecture)
//
//   - Product Architecture Choice:
//       Model A: Manual Marketplace & Explicit Individual Lender Selection (Zero algorithmic pooling,
//                zero auto-matching). Model A is a product architecture fulfilling Para 32(3),
//                not an explicit statutory term invented by the RBI.
//
//   - Internal Operational Controls:
//       Maker-Checker dual control on payment reversals, internal servicing notes & contact logs.
//       Internal servicing notes alone do NOT prove full statutory FPC compliance.
//
//   - Technical Implementation Safeguards:
//       PostgreSQL immutability triggers (trg_p2p_repayment_audit_events_immutability/truncate),
//       BigInt integer-paise conservation, and largest-remainder deterministic fractional allocation.
//       Triggers provide application-level tamper-resistance; they do NOT constitute statutory
//       IT Act electronic signatures, WORM hardware guarantees, or defense against superusers.
// =============================================================================
// Servicing & Delinquency Regulatory Classifications & Mappings
// Canonical Statutory Source:
//   Reserve Bank of India (Non-Banking Financial Companies – Peer to Peer Lending Platform) Directions, 2025
//   (Notification No. RBI/DOR/2025-26/370 / DOR.FIN.REC.No.289/03.10.124/2025-26,
//   issued November 28, 2025, consolidated under RBI Master Direction id=12934;
//   supersedes and repeals the 2017 Master Directions DNBR (PD) 090/03.10.124/2017-18 pursuant to Chapter VI)

export const AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS =
  'RBI Master Direction – NBFC-P2P Directions, 2025 (Notification No. RBI/DOR/2025-26/370, dated November 28, 2025, id=12934)';
//
// Five-Tier Governance Classification:
//   - Tier 1: Statutory Mandates (RBI NBFC-P2P Master Directions):
//       Paragraph 7(3):   Statutory definition of Non-Performing Asset (NPA) (> 90 days overdue)
//       Paragraph 23(1):  Participant Due Diligence (KYC / AML under RBI KYC Directions)
//       Paragraph 23(2):  Credit Assessment & Risk Profiling of Borrowers
//       Paragraph 23(5):  Assistance in disbursement and repayments
//       Paragraph 23(6):  Loan recovery services without platform guarantee
//       Paragraph 26:     ₹50,00,000 Lender Aggregate Exposure Cap (with CA net-worth cert threshold)
//       Paragraph 27:     ₹10,00,000 Borrower Aggregate Exposure Cap across all P2P platforms
//       Paragraph 28:     ₹50,000 Single Lender-to-Borrower Exposure Cap
//       Paragraph 29:     36 Months Maximum Loan Tenure Cap (enforced by DB check constraint)
//       Paragraph 34:     Individual lender approval of recipient before disbursement & contract execution
//       Paragraph 39:     Mandatory Credit Information Company (CIC) bureau reporting
//       Paragraph 40:     Mandatory transparency, fee schedules, and commercial loan disclosures
//       Paragraphs 45–50: Fair Practices Code (FPC) compliance (NOT Paragraph 32(1))
//       Paragraph 46/48:  Recovery conduct, staff training & prohibition of harassment or odd-hour outreach
//
//   - Tier 2: Board-Approved Policies (Provisional in Sandbox pending formal Board adoption):
//       Paragraph 32(1): Participant Eligibility Policy (NOT Fair Practices Code)
//       Paragraph 32(2): Pricing of Platform Services Policy (NOT Credit Assessment)
//       Paragraph 32(3): Matching and Mapping Policy (Operationalized via Model A architecture)
//
//   - Tier 3: Internal Operational Controls:
//       Maker-Checker dual control on payment reversals, internal servicing notes & contact logs.
//       Maker-Checker is an internal operational security control, NOT an express statutory mandate.
//       Internal servicing notes alone do NOT prove full statutory FPC compliance.
//
//   - Tier 4: Product Architecture Choice:
//       Model A: Manual Marketplace & Explicit Individual Lender Selection (Zero algorithmic pooling,
//                zero auto-matching). Model A is a product architecture fulfilling Para 32(3) & Para 34,
//                NOT an explicit statutory term invented by the RBI.
//
//   - Tier 5: Technical Implementation Safeguards:
//       PostgreSQL immutability triggers (trg_p2p_repayment_audit_events_immutability/truncate),
//       BigInt integer-paise conservation, and largest-remainder deterministic fractional allocation.
//       Triggers provide application-level tamper-resistance; they do NOT constitute statutory
//       IT Act electronic signatures, WORM hardware guarantees, or defense against superusers.
// =============================================================================

export const SERVICING_REGULATORY_MAPPINGS = {
  PARTICIPANT_DUE_DILIGENCE: {
    paragraph: '23(1)',
    title: 'Participant Due Diligence',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Mandatory due diligence on participants before onboarding and transaction participation.',
  },
  CREDIT_ASSESSMENT: {
    paragraph: '23(2)',
    title: 'Credit Assessment and Risk Profiling',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Mandatory credit assessment and risk profiling of borrowers, made available to prospective lenders.',
  },
  DISBURSEMENT_REPAYMENT_ASSISTANCE: {
    paragraph: '23(5)',
    title: 'Assistance in Disbursement and Repayments',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide assistance in disbursal and repayment of loan amount without guaranteeing recovery or returns.',
  },
  ASSISTANCE_DISBURSEMENT_REPAYMENTS: {
    paragraph: '23(5)',
    title: 'Assistance in Disbursement and Repayments',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide assistance in disbursal and repayment of loan amount without guaranteeing recovery or returns.',
  },
  LOAN_RECOVERY_SERVICES: {
    paragraph: '23(6)',
    title: 'Recovery Services',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide services for recovery of loans originated on the platform without offering any guarantee.',
  },
  RECOVERY_SERVICES: {
    paragraph: '23(6)',
    title: 'Recovery Services',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide services for recovery of loans originated on the platform without offering any guarantee.',
  },
  FAIR_PRACTICES_CODE: {
    paragraph: '45-50',
    paragraphs: '45-50',
    title: 'Fair Practices Code (FPC)',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform must follow fair recovery practices; zero coercive tactics, intimidation, or harassment.',
  },
  RECOVERY_CONDUCT: {
    paragraph: '46',
    title: 'Conduct of Recovery Staff and Third Parties',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Zero harassment, threatening language, contact at odd hours (outside 7 AM to 7 PM), or unauthorized public disclosures.',
  },
  RECOVERY_CONDUCT_HARASSMENT_PROHIBITION: {
    paragraph: '46',
    title: 'Conduct of Recovery Staff and Third Parties',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Zero harassment, threatening language, contact at odd hours (outside 7 AM to 7 PM), or unauthorized public disclosures.',
  },
  TENURE_CAP: {
    paragraph: '29',
    title: 'Loan Tenure Limitation (Max 36 Months)',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Loans shall not have a tenure exceeding 36 months.',
  },
  TENURE_LIMIT_36_MONTHS: {
    paragraph: '29',
    title: 'Loan Tenure Limitation (Max 36 Months)',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Loans shall not have a tenure exceeding 36 months.',
  },
  INDIVIDUAL_LENDER_APPROVAL: {
    paragraph: '34',
    title: 'Individual Lender Recipient Approval',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'No loan disbursed unless individual lenders approve the individual recipient.',
  },
  CIC_REPORTING: {
    paragraph: '39',
    title: 'Credit Information Company (CIC) Reporting',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Mandatory reporting of loan performance, repayment status, and delinquency data to Credit Information Companies (CICs).',
  },
  MANDATORY_DISCLOSURES: {
    paragraph: '40',
    title: 'Mandatory Disclosures',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Mandatory disclosures of loan terms, fees, interest, overdue tracking, and repayment schedules.',
  },
  STATUTORY_NPA_DEFINITION: {
    paragraph: '7(3)',
    title: 'Statutory Definition of Non-Performing Asset (NPA)',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Non-Performing Asset (NPA) means a loan where interest and/or installment of principal remain overdue for a period of more than 90 days (Chapter I, Paragraph 7(3)).',
  },
  PARTICIPANT_ELIGIBILITY_POLICY: {
    paragraph: '32(1)',
    title: 'Board-Approved Participant Eligibility Policy',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Provisional in development sandbox pending formal Board of Directors adoption.',
  },
  PRICING_POLICY: {
    paragraph: '32(2)',
    title: 'Board-Approved Pricing Policy for Platform Services',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Transparent interest rates, processing fees, and servicing charges approved by the Board.',
  },
  MATCHING_AND_MAPPING_POLICY: {
    paragraph: '32(3)',
    title: 'Board-Approved Matching and Mapping Policy',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Governs loan allocation rules. Implemented via Model A (Manual Marketplace & Explicit Individual Lender Selection). Model A is an architectural product design choice fulfilling Paragraph 32(3) without pooling or auto-matching.',
  },
  MATCHING_MAPPING_POLICY: {
    paragraph: '32(3)',
    title: 'Board-Approved Matching and Mapping Policy',
    statutoryBasis: AUTHORITATIVE_RBI_2025_P2P_DIRECTIONS_BASIS,
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Governs loan allocation rules. Implemented via Model A (Manual Marketplace & Explicit Individual Lender Selection). Model A is an architectural product design choice fulfilling Paragraph 32(3) without pooling or auto-matching.',
  },
  INTERNAL_MAKER_CHECKER: {
    title: 'Dual Control Maker-Checker',
    tier: 'INTERNAL_OPERATIONAL_CONTROL' as const,
    classification: 'INTERNAL_OPERATIONAL_CONTROL' as const,
    description: 'Platform operational security safeguard requiring independent maker recording and checker approval for payment reversals. Not an express statutory requirement, but an internal operational risk control.',
  },
  MODEL_A_ARCHITECTURE: {
    title: 'Model A Manual Marketplace Architecture',
    tier: 'PRODUCT_ARCHITECTURE_CHOICE' as const,
    classification: 'PRODUCT_ARCHITECTURE_CHOICE' as const,
    description: 'Bankscart proprietary product architecture choice: manual marketplace selection fulfilling Para 32(3) and Para 34.',
  },
  POSTGRES_IMMUTABILITY_TRIGGERS: {
    title: 'Database Append-Only Triggers',
    tier: 'TECHNICAL_IMPLEMENTATION_SAFEGUARD' as const,
    classification: 'TECHNICAL_IMPLEMENTATION_SAFEGUARD' as const,
    description: 'PostgreSQL triggers blocking application-level UPDATE, DELETE, and TRUNCATE. Does not constitute statutory IT Act electronic signature or WORM hardware immutability.',
  },
  STATUTORY_NPA_CLASSIFICATION: {
    paragraph: '7(3)',
    title: 'Statutory Default / Non-Performing Asset (NPA) Classification',
    statutoryBasis: 'RBI Master Direction – NBFC-P2P Directions, 2025 (Notification No. RBI/DOR/2025-26/370, dated November 28, 2025, id=12934), Paragraph 7(3) & Board Policy under Paragraph 32',
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    implementationStatus: 'UNIMPLEMENTED_IN_SANDBOX' as const,
    productionGate: 'PRODUCTION_BLOCKER' as const,
    description: 'Platform maintains zero balance-sheet loan assets. Statutory default declaration and NPA asset classification require formal Board-approved Delinquency & Recovery Policy and individual legal determination. Automated default declaration is strictly unautomated and blocked from production deployment pending Board adoption and legal counsel sign-off.',
  },
} as const;

/**
 * Repayment Schedule Status
 *
 * Operational lifecycle states for repayment schedules.
 * NOTE ON STATUTORY NPA / DEFAULT:
 * In Model A P2P platforms, loans are bilateral contracts between individual lenders and borrowers (RBI Para 26).
 * Operational DPD ageing (including OVERDUE_90_PLUS_DAYS) is tracked internally for servicing cases and FPC compliance.
 * Statutory Non-Performing Asset (NPA) classification and statutory default under RBI IRACP / NBFC-SBR
 * prudential norms require formal Board-approved Prudential Norms and Credit Information Company (CIC) reporting.
 * Statutory NPA classification is NOT IMPLEMENTED in the sandbox and is a formal production launch blocker.
 * The schedule status 'IN_DEFAULT' is preserved in the schema for future statutory workflows, but operational
 * delinquency does NOT mutate the schedule status away from 'ACTIVE'.
 */
export type RepaymentScheduleStatus =
  | 'ACTIVE'
  | 'COMPLETED'
  | 'SETTLED'
  | 'CANCELLED'
  | 'IN_DEFAULT'
  | 'WRITTEN_OFF';

export const STATUTORY_NPA_CLASSIFICATION_STATUS = {
  isImplemented: false,
  status: 'UNIMPLEMENTED' as const,
  reason: 'Statutory Non-Performing Asset (NPA) classification under RBI IRACP / NBFC-SBR prudential norms requires formal Board-approved Prudential Norms policy and CIC bureau reporting integration.',
  productionBlocker: true,
} as const;

export const STANDALONE_POSTGRESQL_MULTI_CONNECTION_CONCURRENCY = 'NOT VERIFIED' as const;

export const CONCURRENCY_VERIFICATION_STATUS = {
  status: 'NOT VERIFIED — STANDALONE POSTGRESQL MULTI-CONNECTION CONCURRENCY' as const,
  architecture: 'EMBEDDED_PGLITE_WASM_SINGLE_CONNECTION' as const,
  port5432Listening: false,
  multiConnectionVerified: false,
  rowLockingVerified: 'SERIALIZED_TRANSACTION_EMULATION' as const,
  limitationNotice:
    'Under embedded PGlite WebAssembly single-connection execution, concurrent multi-client connection contention and true kernel-level lock contention cannot be physically executed. True multi-connection concurrency and row locking under independent PostgreSQL server processes remains NOT VERIFIED in sandbox.',
} as const;

/**
 * Authoritative 5-Tier Total Ordering Lock Hierarchy for Servicing Mutations
 *
 * Designed to guarantee deadlock freedom across all payment recording, reconciliation review,
 * and payment reversal flows. Every transactional mutation acquiring multiple locks MUST acquire
 * row locks in strictly ascending tier order:
 *
 * Tier 1: Installment Row Lock (`p2p_repayment_installments FOR UPDATE`)
 * Tier 2: Schedule Row Lock (`p2p_repayment_schedules FOR UPDATE`)
 * Tier 3: Loan Agreement Row Lock (`p2p_loan_agreements FOR UPDATE`)
 * Tier 4: Payment Events Row Lock (`p2p_simulated_payment_events FOR UPDATE` / INSERT)
 * Tier 5: Reconciliation Case Row Lock (`p2p_chronology_reconciliation_cases FOR UPDATE`, acquired conditionally)
 *
 * Deadlock Invariance:
 * Reversals acquire Tiers 1 -> 2 -> 3 -> 4 -> 5.
 * Checker Review does a non-locking pre-lookup of the case to resolve `installment_id`, then
 * acquires Tier 1 (Installment), then acquires Tier 5 (Reconciliation Case), strictly observing
 * non-descending tier order (1 < 5) and preventing lock inversion deadlocks.
 */
export const SERVICING_LOCK_HIERARCHY = {
  tier1: 'p2p_repayment_installments',
  tier2: 'p2p_repayment_schedules',
  tier3: 'p2p_loan_agreements',
  tier4: 'p2p_simulated_payment_events',
  tier5: 'p2p_chronology_reconciliation_cases',
  description: '5-Tier Total Ordering Hierarchy strictly preventing lock inversion deadlocks across servicing transactions',
} as const;

/**
 * Helper to determine whether an overdue duration exceeds the statutory NPA threshold
 * pursuant to RBI Master Direction – Non-Banking Financial Company – Peer to Peer Lending
 * Platform (Reserve Bank) Directions, 2025, Chapter I, Paragraph 7(3).
 *
 * Statutory Rule: Overdue for MORE THAN 90 days (> 90 DPD, i.e. 91 days or more).
 * Exactly 90 days overdue (dpd = 90) remains in operational ageing (OVERDUE_61_90_DAYS)
 * and does NOT exceed the statutory threshold.
 */
export function isStatutoryNpaThresholdExceeded(dpd: number): boolean {
  return dpd > 90;
}

export type CicCapabilityStatus =
  | 'Implemented and tested'
  | 'Implemented as contract/interface only'
  | 'Partially implemented'
  | 'Not implemented'
  | 'Not applicable';

/**
 * Credit Information Company (CIC) Reporting Capability Matrix
 * Statutory Basis:
 *   - RBI Master Direction – NBFC-P2P Directions, 2025, Paragraph 39 (Reporting to Credit Information Companies, sub-paras 39(1), 39(2), 39(3)) & Paragraph 23(3) (Prior explicit consent for bureau pull)
 *   - RBI Master Direction – Credit Information Reporting Directions, 2025 (Master Direction id=12955)
 *   - RBI Circular RBI/2024-25/60 (DoR.FIN.REC.No.32/20.16.056/2024-25) dated August 8, 2024: Fortnightly Reporting Cadence (mandatory effective January 1, 2025)
 *   - RBI Circular RBI/2023-24/72 (DoR.FIN.REC.48/20.16.003/2023-24) dated October 26, 2023: Customer Dispute Turnaround (30-day aggregate TAT / ₹100 per day delayed compensation)
 *   - RBI Circular DNBR(PD).CC.No.019/03.10.01/2014-15 & CICRA 2005 §15: Mandatory membership in ALL FOUR registered CICs
 *
 * Technical & Regulatory Truthfulness:
 *   - Obtaining participant consent under Para 39(3) is merely a condition precedent; it does NOT
 *     constitute implementation of mandatory bureau membership (Para 39(1)) or fortnightly data reporting (Para 39(2)).
 *   - Live CIC reporting and automated bureau transmissions are strictly UNIMPLEMENTED in the pre-registration
 *     sandbox and represent an absolute PRODUCTION_BLOCKER.
 */
export const CIC_REPORTING_CAPABILITY_MATRIX = {
  governingInstrument:
    'RBI Master Direction – Credit Information Reporting Directions, 2025 (Master Direction id=12955), Reserve Bank of India Credit Information Reporting Amendment Directions, 2025 (Notification RBI/DOR/2025-26/117 for NBFCs & RBI/DOR/2025-26/119 for CICs, dated December 4, 2025, effective July 1, 2026; Note: RBI/DOR/2025-26/118 applies to Asset Reconstruction Companies and is NOT applicable to NBFC-P2P platforms), RBI NBFC-P2P Directions 2025 (Paragraph 39), & Circular RBI/2024-25/60 (DoR.FIN.REC.No.32/20.16.056/2024-25)',
  productionBlocker: true,
  reportingCadence: {
    frequency: 'FOUR_CYCLE_MONTHLY',
    referenceDates: [
      '9th day of each month',
      '16th day of each month',
      '23rd day of each month',
      'Last calendar day of each month',
    ],
    incrementalSubmissionDeadlineCalendarDays: 4,
    monthEndSubmissionDeadline: '5th day of succeeding month',
    effectiveMandateDate: '2026-07-01',
    governingNotification: 'RBI/DOR/2025-26/117 & RBI/DOR/2025-26/119 (December 4, 2025)',
    cycles: [
      { cycleNumber: 1, referenceDay: 9, submissionDeadlineCalendarDays: 4, deadlineDay: 13, type: 'INCREMENTAL' },
      { cycleNumber: 2, referenceDay: 16, submissionDeadlineCalendarDays: 4, deadlineDay: 20, type: 'INCREMENTAL' },
      { cycleNumber: 3, referenceDay: 23, submissionDeadlineCalendarDays: 4, deadlineDay: 27, type: 'INCREMENTAL' },
      { cycleNumber: 4, referenceDay: 'LAST_DAY_OF_MONTH', submissionDeadline: '5th day of succeeding month', type: 'FULL_MONTH_END' },
    ],
  },
  disputeResolutionTat: {
    aggregateDays: 30,
    creditInstitutionInvestigationDays: 21,
    cicUpdationDays: 9,
    delayCompensationPaisePerDay: 10000n, // ₹100 per calendar day under RBI circular RBI/2023-24/72
  },
  mandatoryBureaus: [
    'TransUnion CIBIL Limited',
    'Equifax Credit Information Services Private Limited',
    'Experian Credit Information Company of India Private Limited',
    'CRIF High Mark Credit Information Services Private Limited',
  ],
  dataQualityIndexTracking: {
    fileLevelDqiCicTurnaroundDays: 3,
    ciLevelDqiMonthlyDeadlineDayOfMonth: 10,
    platformRole: 'CONSUME_AND_STORE_ONLY' as const,
    generationResponsibleParty: 'CREDIT_INFORMATION_COMPANY' as const,
    governingNotification: 'RBI/DOR/2025-26/119 (CIC Amendment Directions, Dec 4, 2025)',
  },
  capabilities: {
    CONTRACTUAL_CONSENT: {
      status: 'Implemented and tested' as CicCapabilityStatus,
      rawStatus: 'IMPLEMENTED' as const,
      legalReference: 'RBI MD id=12934 Para 39(3); CICRA 2005 §20; DPDP Act 2023 §6',
      description:
        'Contractual borrower consent for CIC reporting collected via onboarding wizard, KYC declarations, and Loan Agreement Clause §12.',
      sourceLocation:
        'src/db/migrations/007_customer_onboarding_kyc_aml_and_compliance.sql & src/lib/agreements/template-renderer.ts',
      productionBlocker: false,
    },
    BUREAU_INQUIRY_CONSENT: {
      status: 'Implemented and tested' as CicCapabilityStatus,
      rawStatus: 'IMPLEMENTED' as const,
      legalReference: 'RBI MD id=12934 Para 23(3); CICRA 2005 §20; DPDP Act 2023 §6',
      description:
        'Prior explicit consent for inbound bureau inquiry pull captured during origination before credit assessment.',
      sourceLocation:
        'src/db/migrations/012_rbi_cicra_incometax_legal_reference_corrections.sql & tests/phase7.2.4-regulatory-reference-corrections.test.ts',
      productionBlocker: false,
    },
    BUREAU_MEMBERSHIP: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'CICRA 2005 §15(1) & §2(f); RBI Circular DNBR(PD).CC.No.019/03.10.01/2014-15; RBI MD 12934 Para 39(1); RBI MD 12955 Chapter II',
      description:
        'Formal registered membership across all 4 licensed CICs (TransUnion CIBIL, Equifax, Experian, CRIF High Mark). Requires RBI Certificate of Registration.',
      productionBlocker: true,
    },
    API_CONNECTIVITY: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12955 Chapter III; RBI IT Governance Directions 2023/2025; CICRA 2005 §19',
      description:
        'Live SFTP, VPN tunnel, or mutual TLS REST API connectivity to authorized CIC ingestion endpoints.',
      productionBlocker: true,
    },
    DATA_FILE_PREPARATION: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12955 Chapter III Section A; RBI Circular DBOD.No.CID.BC.127/20.16.056/2013-14',
      description:
        'Automated generation of standardized fortnightly bureau submission data formats (e.g. TransUnion CIBIL TUDF 6.0, CIR 2.0, or CCR).',
      productionBlocker: true,
    },
    DATA_SUBMISSION: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI Circular RBI/2024-25/60; RBI MD id=12955 Chapter III Section B; RBI MD id=12934 Para 39(1)&(2)',
      description:
        'Fortnightly submission of loan performance, installment ageing, and default records to CICs within 7 calendar days of the 15th and last day of each month.',
      productionBlocker: true,
    },
    ACKNOWLEDGEMENT_RECONCILIATION: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12955 Chapter III Section D (Rectification of rejected data and DQI review)',
      description:
        'Ingestion and parsing of CIC validation error response files (.err, .rej), acceptance acknowledgements, and Data Quality Index (DQI) tracking.',
      productionBlocker: true,
    },
    DISPUTE_RESOLUTION: {
      status: 'Partially implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'CICRA 2005 §21(3); CIC Rules 2006 Rule 20(3); RBI Circular RBI/2023-24/72; RBI MD id=12955 Chapter V Section B',
      description:
        'Internal delinquency cases and servicing notes exist, but dedicated statutory CIC dispute intake, 21-day CI investigation timer, bureau broadcast, and ₹100/day customer compensation ledger are unbuilt.',
      productionBlocker: true,
    },
    DEFAULT_ALERT_PIPELINE: {
      status: 'Implemented as contract/interface only' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI Circular RBI/2023-24/73 Para 2; RBI MD id=12955 Chapter V Section A',
      description:
        'Borrower default & DPD outbound alert notification channels defined in database and UI, but automated dispatch immediately prior to bureau reporting is not wired.',
      productionBlocker: true,
    },
    AUDIT_EVIDENCE: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'CICRA 2005 §19; RBI IT Governance Directions 2023/2025; PMLA 2002 §12',
      description:
        'Tamper-evident external bureau filing receipts and cryptographic transmission audit logs.',
      productionBlocker: true,
    },
    FIRST_LOSS_DEFAULT_GUARANTEE_REPORTING: {
      status: 'Not applicable' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12934 Para 6(1)(ii); RBI Digital Lending Directions',
      description:
        'First loss default guarantee (FLDG) or credit enhancement is strictly prohibited by law for NBFC-P2P platforms. Platform carries zero balance sheet risk.',
      productionBlocker: false,
    },
    BALANCE_SHEET_LOAN_REPORTING: {
      status: 'Not applicable' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12934 Para 6(1)(i); RBI MD id=12955',
      description:
        'NBFC-P2P platforms are strictly prohibited from lending on their own balance sheet; all loans are bilateral participant agreements.',
      productionBlocker: false,
    },
    REJECTED_DATA_RESUBMISSION: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12955 Chapter III Section D & Notification RBI/DOR/2025-26/117',
      statutoryTurnaround: 'Before or along with the next scheduled data submission window / reference date',
      description:
        'Resubmission of rectified rejected or returned credit records to CICs before or along with next scheduled reporting reference date (not generic 7 days; pursuant to Notification RBI/DOR/2025-26/117).',
      productionBlocker: true,
    },
    DATA_QUALITY_INDEX_TRACKING: {
      status: 'Not implemented' as CicCapabilityStatus,
      rawStatus: 'UNIMPLEMENTED' as const,
      legalReference: 'RBI MD id=12955 Chapter III Section D & Notification RBI/DOR/2025-26/117 / 119',
      description:
        'File-level DQI within 3 calendar days (CIC obligation); CI-level DQI monthly by 10th of next month (CIC obligation). Platform records and reads DQI, does not generate it.',
      productionBlocker: true,
    },
  },
} as const;

/**
 * Helper to calculate CIC reporting submission deadlines under both:
 * 1. The transitional fortnightly framework (Circular RBI/2024-25/60, effective Jan 1, 2025 to June 30, 2026):
 *    - 15th of the month -> deadline is 22nd (within 7 calendar days).
 *    - Last day of the month -> deadline is 7th of the succeeding month (within 7 calendar days).
 * 2. The weekly 4-cycle framework (Notifications RBI/DOR/2025-26/117 for NBFCs & RBI/DOR/2025-26/119 for CICs, effective July 1, 2026; note: Notification 118 applies to ARCs):
 *    - 9th of each month -> submission within 4 calendar days (by 13th).
 *    - 16th of each month -> submission within 4 calendar days (by 20th).
 *    - 23rd of each month -> submission within 4 calendar days (by 27th).
 *    - Last day of each month -> full month-end file submission by 5th of the succeeding month.
 *
 * Handles month boundaries, year-end transitions (Dec 31 -> Jan 5/7), and leap years.
 */
export function calculateCicSubmissionDeadline(
  year: number,
  month: number, // 1-12
  cycle:
    | 'WEEKLY_CYCLE_1_9TH'
    | 'WEEKLY_CYCLE_2_16TH'
    | 'WEEKLY_CYCLE_3_23RD'
    | 'WEEKLY_MONTH_END'
    | 'FORTNIGHTLY_1_15TH'
    | 'FORTNIGHTLY_2_MONTH_END'
): { referenceDate: string; deadlineDate: string; deadlineDays: number } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();

  const lastDay = daysInMonth(year, month);

  switch (cycle) {
    case 'WEEKLY_CYCLE_1_9TH':
      return {
        referenceDate: `${year}-${pad(month)}-09`,
        deadlineDate: `${year}-${pad(month)}-13`,
        deadlineDays: 4,
      };
    case 'WEEKLY_CYCLE_2_16TH':
      return {
        referenceDate: `${year}-${pad(month)}-16`,
        deadlineDate: `${year}-${pad(month)}-20`,
        deadlineDays: 4,
      };
    case 'WEEKLY_CYCLE_3_23RD':
      return {
        referenceDate: `${year}-${pad(month)}-23`,
        deadlineDate: `${year}-${pad(month)}-27`,
        deadlineDays: 4,
      };
    case 'WEEKLY_MONTH_END': {
      let nextYear = year;
      let nextMonth = month + 1;
      if (nextMonth > 12) {
        nextMonth = 1;
        nextYear = year + 1;
      }
      return {
        referenceDate: `${year}-${pad(month)}-${pad(lastDay)}`,
        deadlineDate: `${nextYear}-${pad(nextMonth)}-05`,
        deadlineDays: 5,
      };
    }
    case 'FORTNIGHTLY_1_15TH':
      return {
        referenceDate: `${year}-${pad(month)}-15`,
        deadlineDate: `${year}-${pad(month)}-22`,
        deadlineDays: 7,
      };
    case 'FORTNIGHTLY_2_MONTH_END': {
      let nextYear = year;
      let nextMonth = month + 1;
      if (nextMonth > 12) {
        nextMonth = 1;
        nextYear = year + 1;
      }
      return {
        referenceDate: `${year}-${pad(month)}-${pad(lastDay)}`,
        deadlineDate: `${nextYear}-${pad(nextMonth)}-07`,
        deadlineDays: 7,
      };
    }
  }
}

/**
 * Historical Payment Sequence Ordering Classification
 *
 * Distinguishes true transactionally assigned sequence numbers from reconstructed or ambiguous orders:
 *   - AUTHORITATIVE_HISTORICAL_ORDER: Concurrently locked (FOR UPDATE) monotonically assigned sequence.
 *   - DETERMINISTIC_RECONSTRUCTED_ORDER: Post-facto backfilled using ROW_NUMBER() OVER (... ORDER BY created_at ASC, id ASC).
 *   - AMBIGUOUS_HISTORICAL_ORDER: Events with identical created_at timestamps or concurrent un-ordered transactions.
 *   - REQUIRES_MANUAL_RECONCILIATION: Ambiguous payment sequences where automatic LIFO reversal must fail closed.
 */
export const HISTORICAL_SEQUENCE_CLASSIFICATION = {
  AUTHORITATIVE_HISTORICAL_ORDER: 'AUTHORITATIVE_HISTORICAL_ORDER',
  DETERMINISTIC_RECONSTRUCTED_ORDER: 'DETERMINISTIC_RECONSTRUCTED_ORDER',
  AMBIGUOUS_HISTORICAL_ORDER: 'AMBIGUOUS_HISTORICAL_ORDER',
  REQUIRES_MANUAL_RECONCILIATION: 'REQUIRES_MANUAL_RECONCILIATION',
} as const;

export type HistoricalSequenceClassification =
  (typeof HISTORICAL_SEQUENCE_CLASSIFICATION)[keyof typeof HISTORICAL_SEQUENCE_CLASSIFICATION];

export type ChronologyClassification =
  | 'AUTHORITATIVE_HISTORICAL_ORDER'
  | 'DETERMINISTIC_RECONSTRUCTED_ORDER'
  | 'AMBIGUOUS_HISTORICAL_ORDER'
  | 'MANUALLY_RECONCILED';

export type RepaymentInstallmentStatus =
  | 'SCHEDULED'
  | 'DUE'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'OVERDUE'
  | 'WAIVED'
  | 'CANCELLED';

export type DpdBucket =
  | 'NOT_DUE'
  | 'DUE_TODAY'
  | 'OVERDUE_1_7_DAYS'
  | 'OVERDUE_8_30_DAYS'
  | 'OVERDUE_31_60_DAYS'
  | 'OVERDUE_61_90_DAYS'
  | 'OVERDUE_90_PLUS_DAYS'
  | 'SETTLED';

/**
 * Operational Delinquency Ageing Buckets (Workstream F)
 *
 * Strictly mutually exclusive operational delinquency ageing buckets, resolving the historical
 * boundary overlap at 730 DPD (366–729 DPD vs 730+ DPD).
 *
 * Separation of Concerns:
 *   - Operational ageing tracks days past due for servicing workflows and collections conduct (RBI Para 46).
 *   - Statutory NPA (> 90 DPD pursuant to RBI NBFC-P2P Directions 2025 Para 7(3)) is an asset classification
 *     threshold that remains UNIMPLEMENTED in the pre-registration development sandbox.
 */
export type OperationalAgeingBucket =
  | 'DPD_0'
  | 'DPD_1_30'
  | 'DPD_31_60'
  | 'DPD_61_90'
  | 'DPD_91_180'
  | 'DPD_181_365'
  | 'DPD_366_729'
  | 'DPD_730_PLUS';

export interface OperationalAgeingDefinition {
  bucket: OperationalAgeingBucket;
  label: string;
  minDpd: number;
  maxDpd: number | null; // null for open-ended 730+
  isStatutoryNpa: boolean;
}

export const OPERATIONAL_AGEING_BUCKETS: Record<OperationalAgeingBucket, OperationalAgeingDefinition> = {
  DPD_0: { bucket: 'DPD_0', label: '0 DPD', minDpd: 0, maxDpd: 0, isStatutoryNpa: false },
  DPD_1_30: { bucket: 'DPD_1_30', label: '1–30 DPD', minDpd: 1, maxDpd: 30, isStatutoryNpa: false },
  DPD_31_60: { bucket: 'DPD_31_60', label: '31–60 DPD', minDpd: 31, maxDpd: 60, isStatutoryNpa: false },
  DPD_61_90: { bucket: 'DPD_61_90', label: '61–90 DPD', minDpd: 61, maxDpd: 90, isStatutoryNpa: false },
  DPD_91_180: { bucket: 'DPD_91_180', label: '91–180 DPD', minDpd: 91, maxDpd: 180, isStatutoryNpa: true },
  DPD_181_365: { bucket: 'DPD_181_365', label: '181–365 DPD', minDpd: 181, maxDpd: 365, isStatutoryNpa: true },
  DPD_366_729: { bucket: 'DPD_366_729', label: '366–729 DPD', minDpd: 366, maxDpd: 729, isStatutoryNpa: true },
  DPD_730_PLUS: { bucket: 'DPD_730_PLUS', label: '730+ DPD', minDpd: 730, maxDpd: null, isStatutoryNpa: true },
};

export const OPERATIONAL_AGEING_BUCKETS_LIST = Object.values(OPERATIONAL_AGEING_BUCKETS);

/**
 * Classify overdue duration into strictly mutually exclusive operational ageing buckets.
 * Guaranteed no overlap at 730 (<= 729 falls into DPD_366_729; >= 730 falls into DPD_730_PLUS).
 */
export function classifyOperationalAgeingBucket(dpd: number): OperationalAgeingBucket {
  if (dpd <= 0) return 'DPD_0';
  if (dpd <= 30) return 'DPD_1_30';
  if (dpd <= 60) return 'DPD_31_60';
  if (dpd <= 90) return 'DPD_61_90';
  if (dpd <= 180) return 'DPD_91_180';
  if (dpd <= 365) return 'DPD_181_365';
  if (dpd <= 729) return 'DPD_366_729';
  return 'DPD_730_PLUS';
}

export type PaymentEventStatus = 'RECORDED' | 'REVERSED';

export type AttributionStatus = 'ATTRIBUTED' | 'REVERSED';

export type ServicingCaseStatus =
  | 'STANDARD_SERVICING'
  | 'WATCHLIST'
  | 'DELINQUENT_ACTIVE'
  | 'ESCALATED'
  | 'RESOLVED'
  | 'CLOSED';

export type ServicingActionType =
  | 'NOTE'
  | 'CONTACT_ATTEMPT'
  | 'BORROWER_RESPONSE'
  | 'PROMISE_TO_PAY'
  | 'FOLLOW_UP_SCHEDULED'
  | 'CASE_ESCALATION'
  | 'EXCEPTION_FLAGGED'
  | 'RESOLUTION_NOTE';

export type ReconciliationExceptionType =
  | 'OVERPAYMENT_ATTEMPTED'
  | 'NEGATIVE_BALANCE'
  | 'ATTRIBUTION_MISMATCH'
  | 'PRINCIPAL_DISCREPANCY'
  | 'INTEREST_DISCREPANCY'
  | 'DPD_MISMATCH'
  | 'ORPHAN_PAYMENT'
  | 'HISTORICAL_CHRONOLOGY_RECONCILIATION';

export type ExceptionSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type ExceptionStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'DISMISSED';

export const SIMULATED_PAYMENT_MARKER = 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED' as const;
export const SIMULATED_REVERSAL_MARKER = 'SIMULATED_PAYMENT_REVERSAL — NO REAL MONEY MOVED' as const;
export const SIMULATED_ATTRIBUTION_MARKER = 'SIMULATED_ATTRIBUTION — NO LENDER PAYOUT EXECUTED' as const;

export interface P2pRepaymentScheduleRecord {
  id: bigint;
  schedule_uuid: string;
  agreement_id: bigint;
  agreement_version_id: bigint;
  borrower_id: bigint;
  total_principal_paise: bigint;
  total_interest_paise: bigint;
  total_repayable_paise: bigint;
  total_installments: number;
  paid_principal_paise: bigint;
  paid_interest_paise: bigint;
  paid_total_paise: bigint;
  outstanding_principal_paise: bigint;
  outstanding_interest_paise: bigint;
  outstanding_total_paise: bigint;
  status: RepaymentScheduleStatus;
  created_by_user_id?: bigint;
  created_at: Date;
  updated_at: Date;
}

export interface P2pRepaymentInstallmentRecord {
  id: bigint;
  installment_uuid: string;
  schedule_id: bigint;
  agreement_id: bigint;
  installment_number: number;
  due_date: string; // ISO date YYYY-MM-DD
  opening_principal_paise: bigint;
  scheduled_principal_paise: bigint;
  scheduled_interest_paise: bigint;
  total_installment_paise: bigint;
  closing_principal_paise: bigint;
  paid_principal_paise: bigint;
  paid_interest_paise: bigint;
  paid_total_paise: bigint;
  outstanding_principal_paise: bigint;
  outstanding_interest_paise: bigint;
  outstanding_total_paise: bigint;
  status: RepaymentInstallmentStatus;
  dpd: number;
  dpd_bucket: DpdBucket;
  last_payment_date?: string;
  ledger_version: number;
  created_at: Date;
  updated_at: Date;
}

export interface P2pSimulatedPaymentEventRecord {
  id: bigint;
  event_uuid: string;
  agreement_id: bigint;
  installment_id: bigint;
  borrower_id: bigint;
  payment_sequence_number: number;
  chronology_classification: ChronologyClassification;
  external_settlement_reference?: string | null;
  amount_paise: bigint;
  principal_component_paise: bigint;
  interest_component_paise: bigint;
  payment_date: string;
  payment_reference: string;
  simulation_marker: typeof SIMULATED_PAYMENT_MARKER;
  recorded_by_user_id: bigint;
  recorded_by_role: string;
  status: PaymentEventStatus;
  idempotency_key: string;
  notes?: string;
  created_at: Date;
}

export interface P2pSimulatedPaymentReversalRecord {
  id: bigint;
  reversal_uuid: string;
  original_payment_event_id: bigint;
  agreement_id: bigint;
  installment_id: bigint;
  reversal_amount_paise: bigint;
  reversed_by_user_id: bigint;
  reversed_by_role: string;
  reason: string;
  simulation_marker: typeof SIMULATED_REVERSAL_MARKER;
  settlement_proof_reference?: string | null;
  manual_reconciliation_ref?: string | null;
  reconciliation_case_id?: bigint | null;
  created_at: Date;
}

export type ChronologyReconciliationCaseStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'INVALIDATED'
  | 'SUPERSEDED'
  | 'EXECUTED';

export type ChronologyEvidenceSourceType =
  | 'BANK_STATEMENT_CREDIT'
  | 'ESCROW_UTR_CONFIRMATION'
  | 'TREASURY_SWIFT_ADVICE'
  | 'PAYMENT_GATEWAY_SETTLEMENT_RECORD';

export type EvidenceVerificationStatus =
  | 'PENDING_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED'
  | 'REFERENCE_ONLY';

export interface ProposedEventMapping {
  paymentEventId: bigint;
  reconstructedSequenceNumber: number;
  proposedSequenceNumber: number;
  evidenceReference: string;
  evidenceSha256?: string;
  evidenceSourceType: ChronologyEvidenceSourceType;
  evidenceNotes?: string;
  isReferenceOnly?: boolean;
  evidenceDocumentUri?: string;
  evidenceRawBytesSha256?: string;
}

export interface ChronologyReconciliationCaseRecord {
  id: bigint;
  case_uuid: string;
  installment_id: bigint;
  agreement_id: bigint;
  status: ChronologyReconciliationCaseStatus;
  reconciliation_reason: string;
  mapping_hash: string;
  case_version: number;
  submitted_by_user_id: bigint;
  submitted_by_role: string;
  submitted_at?: Date | null;
  reviewed_by_user_id?: bigint | null;
  reviewed_by_role?: string | null;
  reviewed_at?: Date | null;
  review_notes?: string | null;
  rejection_reason?: string | null;
  executed_at?: Date | null;
  reversal_execution_id?: bigint | null;
  invalidated_at?: Date | null;
  invalidation_reason?: string | null;
  approved_installment_version?: number | null;
  approved_event_set_hash?: string | null;
  evidence_verification_summary?: Record<string, any> | null;
  created_at: Date;
  updated_at: Date;
}

export interface ChronologyReconciliationEventRecord {
  id: bigint;
  case_id: bigint;
  payment_event_id: bigint;
  reconstructed_sequence_number: number;
  proposed_sequence_number: number;
  evidence_reference: string;
  evidence_sha256: string;
  evidence_source_type: ChronologyEvidenceSourceType;
  evidence_submission_timestamp: Date;
  evidence_notes?: string | null;
  evidence_verification_status: EvidenceVerificationStatus;
  evidence_document_uri?: string | null;
  evidence_raw_bytes_sha256?: string | null;
  verified_by_user_id?: bigint | null;
  verified_at?: Date | null;
  verification_reason?: string | null;
  is_reference_only: boolean;
  evidence_version: number;
  created_at: Date;
  updated_at: Date;
}

export interface CanonicalEventSetItem {
  id: bigint | string;
  payment_sequence_number: number;
  amount_paise?: bigint | string | number;
  principal_component_paise?: bigint | string | number;
  interest_component_paise?: bigint | string | number;
  status?: string;
  payment_date?: string | Date;
  installment_id?: bigint | string | number;
  reversal_reference?: string | bigint;
  event_version?: number;
}

/**
 * Deterministically compute canonical SHA-256 hash of active payment events on an installment.
 * Used for event-set drift detection and snapshot verification during reversal.
 * Covers all material financial state: id, sequence, amount, principal/interest components,
 * status, payment_date, installment, reversal_reference, and event_version.
 */
export function computeEventSetHash(
  events: CanonicalEventSetItem[]
): string {
  // Sort deterministically: primary by payment_sequence_number ASC, secondary by id ASC
  const sorted = [...events].sort((a, b) => {
    if (a.payment_sequence_number !== b.payment_sequence_number) {
      return a.payment_sequence_number - b.payment_sequence_number;
    }
    const idA = BigInt(a.id);
    const idB = BigInt(b.id);
    return idA < idB ? -1 : idA > idB ? 1 : 0;
  });

  const canonicalItems = sorted.map((e) => {
    const idStr = e.id.toString();
    const seqStr = e.payment_sequence_number.toString();
    const amtStr = e.amount_paise !== undefined ? e.amount_paise.toString() : '0';
    const statusStr = e.status || 'RECORDED';
    let dateStr = '';
    if (e.payment_date) {
      dateStr = typeof e.payment_date === 'string'
        ? e.payment_date.split('T')[0]
        : e.payment_date.toISOString().split('T')[0];
    }
    const instStr = e.installment_id ? e.installment_id.toString() : '';

    const parts = [
      `id=${idStr}`,
      `seq=${seqStr}`,
      `amt=${amtStr}`,
    ];
    if (e.principal_component_paise !== undefined) {
      parts.push(`prin=${e.principal_component_paise.toString()}`);
    }
    if (e.interest_component_paise !== undefined) {
      parts.push(`int=${e.interest_component_paise.toString()}`);
    }
    parts.push(`status=${statusStr}`);
    parts.push(`date=${dateStr}`);
    parts.push(`inst=${instStr}`);
    if (e.reversal_reference !== undefined && e.reversal_reference !== null) {
      parts.push(`rev=${e.reversal_reference.toString()}`);
    }
    if (e.event_version !== undefined && e.event_version !== null) {
      parts.push(`ver=${e.event_version.toString()}`);
    }

    return parts.join(';');
  });

  const representation = canonicalItems.join('|');
  return crypto.createHash('sha256').update(representation, 'utf8').digest('hex');
}

export interface P2pLenderRepaymentAttributionRecord {
  id: bigint;
  attribution_uuid: string;
  payment_event_id: bigint;
  agreement_id: bigint;
  installment_id: bigint;
  lender_id: bigint;
  commitment_id: bigint;
  share_bps: number;
  principal_share_paise: bigint;
  interest_share_paise: bigint;
  total_attributed_paise: bigint;
  attribution_status: AttributionStatus;
  simulation_marker: typeof SIMULATED_ATTRIBUTION_MARKER;
  created_at: Date;
}

export interface P2pServicingCaseRecord {
  id: bigint;
  case_uuid: string;
  agreement_id: bigint;
  borrower_id: bigint;
  current_dpd: number;
  dpd_bucket: DpdBucket;
  total_overdue_paise: bigint;
  oldest_unpaid_due_date?: string;
  case_status: ServicingCaseStatus;
  assigned_to_user_id?: bigint;
  created_at: Date;
  updated_at: Date;
}

export interface P2pServicingNoteRecord {
  id: bigint;
  case_id: bigint;
  agreement_id: bigint;
  author_user_id: bigint;
  author_role: string;
  action_type: ServicingActionType;
  notes: string;
  follow_up_date?: string;
  created_at: Date;
}

export interface P2pReconciliationRunRecord {
  id: bigint;
  run_uuid: string;
  run_by_user_id: bigint;
  total_schedules_checked: number;
  total_installments_checked: number;
  total_exceptions_found: number;
  run_summary: Record<string, any>;
  created_at: Date;
}

export interface P2pReconciliationExceptionRecord {
  id: bigint;
  run_id?: bigint;
  agreement_id?: bigint;
  installment_id?: bigint;
  exception_type: ReconciliationExceptionType;
  severity: ExceptionSeverity;
  description: string;
  status: ExceptionStatus;
  resolved_by_user_id?: bigint;
  resolution_notes?: string;
  created_at: Date;
  resolved_at?: Date;
}

export interface P2pRepaymentAuditEventRecord {
  id: bigint;
  agreement_id: bigint;
  installment_id?: bigint;
  event_type: string;
  actor_user_id?: bigint;
  actor_role: string;
  from_status?: string;
  to_status: string;
  notes?: string;
  payload: Record<string, any>;
  created_at: Date;
}

export interface BorrowerServicingDashboardView {
  borrowerId: bigint;
  simulationNotice: string;
  activeSchedulesCount: number;
  totalOutstandingPrincipalPaise: bigint;
  totalOutstandingInterestPaise: bigint;
  totalOutstandingPaise: bigint;
  totalOverduePaise: bigint;
  currentDpd: number;
  dpdBucket: DpdBucket;
  nextInstallment?: {
    agreementNumber: string;
    installmentNumber: number;
    dueDate: string;
    amountPaise: bigint;
    principalPaise: bigint;
    interestPaise: bigint;
    status: RepaymentInstallmentStatus;
  };
  schedules: Array<{
    agreementId: bigint;
    agreementNumber: string;
    totalPrincipalPaise: bigint;
    totalInterestPaise: bigint;
    totalRepayablePaise: bigint;
    paidTotalPaise: bigint;
    outstandingTotalPaise: bigint;
    outstandingPrincipalPaise: bigint;
    status: RepaymentScheduleStatus;
    installments: P2pRepaymentInstallmentRecord[];
    recentPayments: P2pSimulatedPaymentEventRecord[];
  }>;
}

export interface LenderServicingDashboardView {
  lenderId: bigint;
  simulationNotice: string;
  totalCommittedPaise: bigint;
  totalPrincipalReceivedPaise: bigint;
  totalInterestReceivedPaise: bigint;
  totalReturnsReceivedPaise: bigint;
  participations: Array<{
    agreementId: bigint;
    agreementNumber: string;
    borrowerPseudonym: string; // e.g. "Borrower #B-1089" (Privacy protected)
    shareBps: number;
    committedAmountPaise: bigint;
    attributedPrincipalPaise: bigint;
    attributedInterestPaise: bigint;
    totalAttributedPaise: bigint;
    attributions: P2pLenderRepaymentAttributionRecord[];
  }>;
}

export interface OperationsServicingDashboardView {
  simulationNotice: string;
  summary: {
    totalActiveSchedules: number;
    totalActiveAgreementsPaise: bigint;
    totalPaidPaise: bigint;
    totalOverduePaise: bigint;
    totalOpenExceptions: number;
    dpdDistribution: Record<DpdBucket, number>;
  };
  overdueCases: P2pServicingCaseRecord[];
  openExceptions: P2pReconciliationExceptionRecord[];
  recentPaymentEvents: P2pSimulatedPaymentEventRecord[];
}
