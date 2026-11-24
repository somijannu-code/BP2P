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

export const SERVICING_REGULATORY_MAPPINGS = {
  DISBURSEMENT_REPAYMENT_ASSISTANCE: {
    paragraph: '23(5)',
    title: 'Assistance in Disbursement and Repayments',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide assistance in disbursal and repayment of loan amount without guaranteeing recovery or returns.',
  },
  ASSISTANCE_DISBURSEMENT_REPAYMENTS: {
    paragraph: '23(5)',
    title: 'Assistance in Disbursement and Repayments',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide assistance in disbursal and repayment of loan amount without guaranteeing recovery or returns.',
  },
  LOAN_RECOVERY_SERVICES: {
    paragraph: '23(6)',
    title: 'Recovery Services',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide services for recovery of loans originated on the platform.',
  },
  RECOVERY_SERVICES: {
    paragraph: '23(6)',
    title: 'Recovery Services',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform may provide services for recovery of loans originated on the platform.',
  },
  FAIR_PRACTICES_CODE: {
    paragraph: '45-50',
    paragraphs: '45-50',
    title: 'Fair Practices Code (FPC)',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Platform must follow fair recovery practices; no coercive tactics or harassment.',
  },
  RECOVERY_CONDUCT: {
    paragraph: '46',
    title: 'Conduct of Recovery Staff and Third Parties',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Zero harassment, threatening language, contact at odd hours, or unauthorized disclosures.',
  },
  RECOVERY_CONDUCT_HARASSMENT_PROHIBITION: {
    paragraph: '46',
    title: 'Conduct of Recovery Staff and Third Parties',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Zero harassment, threatening language, contact at odd hours, or unauthorized disclosures.',
  },
  TENURE_CAP: {
    paragraph: '29',
    title: 'Loan Tenure Limitation (Max 36 Months)',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Loans shall not have a tenure exceeding 36 months.',
  },
  TENURE_LIMIT_36_MONTHS: {
    paragraph: '29',
    title: 'Loan Tenure Limitation (Max 36 Months)',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Loans shall not have a tenure exceeding 36 months.',
  },
  INDIVIDUAL_LENDER_APPROVAL: {
    paragraph: '34',
    title: 'Individual Lender Recipient Approval',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'No loan disbursed unless individual lenders approve the individual recipient.',
  },
  MANDATORY_DISCLOSURES: {
    paragraph: '40',
    title: 'Mandatory Disclosures',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'STATUTORY_MANDATE' as const,
    classification: 'STATUTORY_OBLIGATION' as const,
    description: 'Mandatory disclosures of loan terms, fees, interest, overdue tracking, and repayment schedules.',
  },
  PARTICIPANT_ELIGIBILITY_POLICY: {
    paragraph: '32(1)',
    title: 'Board-Approved Participant Eligibility Policy',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Provisional in development sandbox pending formal Board of Directors adoption.',
  },
  PRICING_POLICY: {
    paragraph: '32(2)',
    title: 'Board-Approved Pricing Policy',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Transparent interest rates and fee structure approved by the Board.',
  },
  MATCHING_AND_MAPPING_POLICY: {
    paragraph: '32(3)',
    title: 'Board-Approved Matching and Mapping Policy',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Governs loan allocation rules. Implemented via Model A (Manual Marketplace & Explicit Individual Lender Selection). Model A is an architectural product design choice fulfilling Paragraph 32(3) without pooling or auto-matching.',
  },
  MATCHING_MAPPING_POLICY: {
    paragraph: '32(3)',
    title: 'Board-Approved Matching and Mapping Policy',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025',
    tier: 'BOARD_APPROVED_POLICY' as const,
    classification: 'BOARD_APPROVED_POLICY' as const,
    description: 'Governs loan allocation rules. Implemented via Model A (Manual Marketplace & Explicit Individual Lender Selection). Model A is an architectural product design choice fulfilling Paragraph 32(3) without pooling or auto-matching.',
  },
  INTERNAL_MAKER_CHECKER: {
    title: 'Dual Control Maker-Checker',
    tier: 'INTERNAL_OPERATIONAL_CONTROL' as const,
    classification: 'INTERNAL_OPERATIONAL_CONTROL' as const,
    description: 'Platform operational security safeguard requiring independent maker recording and checker approval for payment reversals.',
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
    paragraph: '32',
    title: 'Statutory Default / Non-Performing Asset (NPA) Classification',
    statutoryBasis: 'RBI Master Direction - NBFC-P2P Directions, 2025 (Paragraph 32) & IRACP Prudential Norms',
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
 * In Model A P2P platforms, loans are bilateral contracts between individual lenders and borrowers (RBI Para 24(1)).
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
  | 'IN_DEFAULT';

export const STATUTORY_NPA_CLASSIFICATION_STATUS = {
  isImplemented: false,
  status: 'UNIMPLEMENTED' as const,
  reason: 'Statutory Non-Performing Asset (NPA) classification under RBI IRACP / NBFC-SBR prudential norms requires formal Board-approved Prudential Norms policy and CIC bureau reporting integration.',
  productionBlocker: true,
} as const;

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
  | 'ORPHAN_PAYMENT';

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
  created_at: Date;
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
