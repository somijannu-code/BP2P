// =============================================================================
// Repayment Schedule Management, Loan Servicing & Delinquency Domain Types
// Phase 26: Model A Manual Marketplace & Explicit Individual Servicing
//
// Regulatory Baseline:
//   - RBI Master Direction – NBFC-P2P Directions, 2025:
//       Paragraph 23: Participant Due Diligence & Servicing Obligations
//       Paragraph 26: ₹50,00,000 Lender Aggregate Cap Across All P2P Platforms
//       Paragraph 27: ₹10,00,000 Borrower Aggregate Cap Across All P2P Platforms
//       Paragraph 28: Single Lender-to-Borrower Exposure Cap
//       Paragraph 29: 36 Months Maximum Loan Tenure Cap
//       Paragraph 32: Board-Approved Policies (Provisional in Sandbox)
//       Paragraph 34: Individual Lender Visibility (Fractional repayments attributed directly to each lender)
//       Paragraph 40: Mandatory Disclosures (Principal, interest, overdue tracking, lender-wise schedules)
//       Paragraph 46: Risk Declaration (Default risk; no platform guarantee)
//
// Fair Practices Code (FPC) Invariant:
//   - Zero coercive collections, zero third-party harassment, zero external communications in sandbox.
//   - Purely internal operational servicing notes, contact tracking, and delinquency ageing.
//
// Financial Isolation Invariant:
//   - ZERO real loans created, zero escrow transfers, zero general ledger lines.
//   - All payment events are strictly marked: 'SIMULATED_PAYMENT — NO REAL MONEY RECEIVED'.
//   - All attributions are strictly marked: 'SIMULATED_ATTRIBUTION — NO LENDER PAYOUT EXECUTED'.
// =============================================================================

export type RepaymentScheduleStatus =
  | 'ACTIVE'
  | 'COMPLETED'
  | 'SETTLED'
  | 'CANCELLED'
  | 'IN_DEFAULT';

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
