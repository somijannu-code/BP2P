// =============================================================================
// Trustee Escrow Provider Contracts & Types
// Conforms to: RBI NBFC-P2P Directions Section 9 (Dual Escrow Mechanism)
// Target provider: escrow trustee and bank to be appointed (none appointed yet)
// =============================================================================

export type EscrowAccountType = 'DISBURSEMENT' | 'COLLECTION';

export type EscrowTransferStatus =
  | 'CREATED'
  | 'PENDING'
  | 'SUBMITTED'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REVERSED'
  | 'EXPIRED'
  | 'UNKNOWN';

export interface EscrowAccountInfo {
  id: string;
  accountUuid: string;
  accountNumber: string;
  ifscCode: string;
  trusteeName: string;
  bankName: string;
  accountType: EscrowAccountType;
  reportedBalancePaise: bigint;
  currency: string;
  isActive: boolean;
}

export interface EscrowTransferInstruction {
  transferType: 'DISBURSEMENT_TO_BORROWER' | 'LENDER_CAPITAL_REFUND' | 'INTER_ESCROW_SETTLEMENT' | 'FEE_SWEEP' | 'LENDER_REPAYMENT_PAYOUT';
  sourceAccountId: bigint;
  beneficiaryName: string;
  beneficiaryAccount: string;
  beneficiaryIfsc: string;
  amountPaise: bigint;
  idempotencyKey: string;
  notes?: string;
}

export interface EscrowTransferResult {
  requestUuid: string;
  status: EscrowTransferStatus;
  utrNumber?: string;
  providerReference?: string;
  failureReason?: string;
  environment: 'sandbox' | 'production';
  executedAt: string;
}

export interface EscrowStatementLine {
  id?: string;
  statementDate: string;
  transactionDate: string;
  valueDate: string;
  narration: string;
  refNumber: string;
  debitPaise: bigint;
  creditPaise: bigint;
  balancePaise: bigint;
  isReconciled: boolean;
}

export interface IEscrowProvider {
  getAccountInfo(accountUuid: string): Promise<EscrowAccountInfo>;
  initiateTransfer(instruction: EscrowTransferInstruction): Promise<EscrowTransferResult>;
  getTransactionStatus(requestUuid: string): Promise<EscrowTransferResult>;
  fetchStatement(accountUuid: string, date: string): Promise<EscrowStatementLine[]>;
}
