// =============================================================================
// Repayment Collections, eNACH Mandates & Amortization Contracts & Types
// Conforms to: NPCI eNACH/NACH Guidelines & RBI Fair Practices Code
// Target Providers: Razorpay Subscriptions / Cashfree Autopay / Setu BBPS / NPCI
// =============================================================================

export type MandateStatus =
  | 'CREATED'
  | 'PENDING_AUTH'
  | 'ACTIVE'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED';

export type MandateType = 'ENACH_NETBANKING' | 'ENACH_DEBIT_CARD' | 'UPI_AUTOPAY' | 'PHYSICAL_NACH';

export type ScheduleStatus =
  | 'PENDING'
  | 'DUE'
  | 'PAID'
  | 'OVERDUE'
  | 'PARTIALLY_PAID'
  | 'WAIVED';

export type CollectionStatus =
  | 'INITIATED'
  | 'SUBMITTED'
  | 'PROCESSING'
  | 'SUCCESS'
  | 'FAILED'
  | 'REVERSED';

export interface CollectionMandate {
  id: string;
  mandateUuid: string;
  borrowerId: string;
  loanId: string;
  mandateType: MandateType;
  maxAmountPaise: bigint;
  status: MandateStatus;
  bankAccountNumber: string;
  bankIfsc: string;
  bankName: string;
  umrn?: string; // Unique Mandate Reference Number (NPCI)
  authUrl?: string;
  startDate: string;
  endDate: string;
  createdAt: string;
  updatedAt: string;
}

export interface RepaymentScheduleItem {
  id?: string;
  loanId: string;
  installmentNumber: number;
  dueDate: string;
  principalPaise: bigint;
  interestPaise: bigint;
  feePaise: bigint;
  totalDuePaise: bigint;
  paidAmountPaise: bigint;
  status: ScheduleStatus;
  paidDate?: string;
}

export interface CollectionRequestInstruction {
  mandateId: bigint;
  loanId: bigint;
  scheduleId: bigint;
  amountPaise: bigint;
  attemptNumber?: number;
}

export interface CollectionResult {
  requestUuid: string;
  status: CollectionStatus;
  providerTransactionId?: string;
  gatewayName: string;
  errorCode?: string;
  errorMessage?: string;
  settledAt?: string;
  executedAt: string;
}

export interface PaymentWebhookPayload {
  gatewayName: string;
  eventType: string;
  mandateUuid?: string;
  requestUuid: string;
  loanId: string;
  scheduleId: string;
  amountPaise: string;
  status: 'SUCCESS' | 'FAILED' | 'REVERSED';
  providerTransactionId: string;
  errorCode?: string;
  errorMessage?: string;
  timestamp: string;
}

export interface ICollectionProvider {
  createMandate(
    borrowerId: bigint,
    loanId: bigint,
    bankDetails: {
      accountNumber: string;
      ifsc: string;
      bankName: string;
      mandateType: MandateType;
    },
    maxAmountPaise: bigint
  ): Promise<CollectionMandate>;

  getMandateStatus(mandateUuid: string): Promise<CollectionMandate>;

  presentCollection(instruction: CollectionRequestInstruction): Promise<CollectionResult>;

  verifyWebhookSignature(payload: string, signature: string, timestamp: string): Promise<boolean>;

  processWebhook(payload: PaymentWebhookPayload): Promise<CollectionResult>;
}
